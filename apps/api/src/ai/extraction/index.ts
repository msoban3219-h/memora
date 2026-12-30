import { Readability } from '@mozilla/readability';
import { Parser } from 'htmlparser2';
import { parseHTML } from 'linkedom';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy, renderPageAsImage } from 'unpdf';
import { env } from '../../config/env.js';
import { PermanentJobError } from '../../utils/errors.js';
import { normaliseText, withTimeout } from '../../utils/text.js';
import { sectionsFromMarkdown, type Section } from '../chunker.js';
import { fetchPage } from './safeFetch.js';

export interface Extracted {
  sections: Section[];
  title?: string;
  description?: string;
  siteName?: string;
  pageCount?: number;
  ocrPages?: number;
}
/** Reads text from an image, or null when AI processing is not allowed for this user. */
export type Ocr = ((image: Buffer, mimeType: string) => Promise<string>) | null;

const MIN_PAGE_CHARS = 20;
const clean = (sections: Section[]) =>
  sections
    .map((section) => ({ ...section, text: normaliseText(section.text) }))
    .filter((section) => section.text);

export async function extractPdf(file: Buffer, ocr: Ocr): Promise<Extracted> {
  let pdf;
  try {
    pdf = await withTimeout(getDocumentProxy(new Uint8Array(file)), 60_000, 'Opening the PDF took too long');
  } catch (error) {
    if ((error as Error).name === 'PasswordException') {
      throw new PermanentJobError('This PDF is password protected. Remove the password and upload it again.');
    }
    throw new PermanentJobError('This PDF is damaged or cannot be read');
  }
  if (pdf.numPages > env.MAX_PDF_PAGES) {
    throw new PermanentJobError(`This PDF has ${pdf.numPages} pages. The limit is ${env.MAX_PDF_PAGES}.`);
  }
  const { text } = await withTimeout(
    extractText(pdf, { mergePages: false }),
    120_000,
    'Reading the PDF took too long',
  );
  const sections: Section[] = text.map((page, index) => ({ text: page, page: index + 1, heading: null }));

  let ocrPages = 0;
  if (ocr) {
    for (const section of sections) {
      if (section.text.replace(/\s/g, '').length >= MIN_PAGE_CHARS || ocrPages >= env.MAX_OCR_PAGES) continue;
      const image = await renderPageAsImage(pdf, section.page!, {
        canvasImport: () => import('@napi-rs/canvas'),
        scale: 2,
      });
      section.text = await ocr(Buffer.from(image), 'image/png');
      ocrPages++;
    }
  }
  const readable = clean(sections);
  if (readable.length === 0) {
    throw new PermanentJobError(
      ocr
        ? 'No readable text was found in this PDF'
        : 'This PDF looks scanned. Turn on AI processing in Settings to read it, then retry.',
    );
  }
  return { sections: readable, pageCount: pdf.numPages, ocrPages };
}

export async function extractDocx(file: Buffer): Promise<Extracted> {
  let html: string;
  try {
    ({ value: html } = await withTimeout(
      mammoth.convertToHtml(
        { buffer: file },
        // Images are dropped: only text is indexed.
        { convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' })) },
      ),
      60_000,
      'Reading the document took too long',
    ));
  } catch {
    throw new PermanentJobError('This document is damaged or cannot be read');
  }
  const sections = clean(sectionsFromHtml(html));
  if (sections.length === 0) throw new PermanentJobError('No readable text was found in this document');
  return { sections };
}

const MAX_HTML_DEPTH = 256;
const MAX_HTML_ELEMENTS = 100_000;

/**
 * Building and searching a document takes time that grows with the square of its depth, so a small
 * hostile page could block the worker for hours. This check reads the tags once and stops early.
 */
function parseSafely(html: string) {
  let depth = 0;
  let elements = 0;
  const parser = new Parser({
    onopentag() {
      if (++depth > MAX_HTML_DEPTH || ++elements > MAX_HTML_ELEMENTS) {
        throw new PermanentJobError('This page or document is too complex to read');
      }
    },
    onclosetag() {
      depth--;
    },
  });
  parser.end(html);
  return parseHTML(html);
}

function sectionsFromHtml(html: string): Section[] {
  const { document } = parseSafely(`<!doctype html><html><body>${html}</body></html>`);
  const sections: Section[] = [];
  let heading: string | null = null;
  let parts: string[] = [];
  const flush = () => {
    if (parts.length) sections.push({ text: parts.join('\n\n'), page: null, heading });
    parts = [];
  };
  const blocks = document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,tr');
  for (const block of blocks as unknown as Element[]) {
    // Skip containers whose inner blocks are visited separately, so text is not repeated.
    if (block.querySelector('p,li,pre,h1,h2,h3,h4,h5,h6,tr') && block.tagName !== 'TR') continue;
    if (block.tagName !== 'TR' && block.closest('tr')) continue;
    const text =
      block.tagName === 'TR'
        ? [...block.children].map((cell) => cell.textContent?.trim() ?? '').join(' | ')
        : (block.textContent?.trim() ?? '');
    if (!text) continue;
    if (/^H[1-6]$/.test(block.tagName)) {
      flush();
      heading = text.slice(0, 200);
    }
    parts.push(block.tagName === 'LI' ? `- ${text}` : text);
  }
  flush();
  return sections;
}

export async function extractUrl(address: string): Promise<Extracted> {
  const page = await fetchPage(address);
  return parsePage(page.html, page.url);
}

export function parsePage(html: string, url: string): Extracted {
  const { document } = parseSafely(html);
  const meta = (...names: string[]) => {
    for (const name of names) {
      const value = document
        .querySelector(`meta[property="${name}"],meta[name="${name}"]`)
        ?.getAttribute('content')
        ?.trim();
      if (value) return value;
    }
    return undefined;
  };
  const title = meta('og:title', 'twitter:title') ?? document.querySelector('title')?.textContent?.trim();
  const description = meta('og:description', 'description', 'twitter:description');
  const siteName = meta('og:site_name') ?? new URL(url).hostname.replace(/^www\./, '');
  // Readability changes the document, so metadata is read first.
  const article = new Readability(document as unknown as Document).parse();
  let sections = article?.content ? clean(sectionsFromHtml(article.content)) : [];
  if (sections.length === 0 && description)
    sections = clean([{ text: description, page: null, heading: null }]);
  if (sections.length === 0) {
    throw new PermanentJobError(
      'No readable text was found on this page. It may need a login or JavaScript.',
    );
  }
  return {
    sections,
    siteName: siteName.slice(0, 120),
    ...(title ? { title: normaliseText(title).slice(0, 200) } : {}),
    ...(description ? { description: normaliseText(description).slice(0, 1000) } : {}),
  };
}

export async function extractImage(file: Buffer, mimeType: string, ocr: Ocr): Promise<Extracted> {
  if (!ocr) {
    throw new PermanentJobError('Turn on AI processing in Settings to read text from images, then retry.');
  }
  const sections = clean([{ text: await ocr(file, mimeType), page: null, heading: null }]);
  if (sections.length === 0) throw new PermanentJobError('No readable text was found in this image');
  return { sections, ocrPages: 1 };
}

export const extractPlain = (text: string): Extracted => ({ sections: clean(sectionsFromMarkdown(text)) });
