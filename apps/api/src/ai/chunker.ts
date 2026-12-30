import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';

export interface Section {
  text: string;
  page: number | null;
  heading: string | null;
}

// About 500 tokens with 15% overlap, assuming roughly four characters per token.
const splitter = new RecursiveCharacterTextSplitter({
  chunkSize: 2000,
  chunkOverlap: 300,
  separators: ['\n\n', '\n', '. ', '? ', '! ', ' ', ''],
});

/** Splits each section on its own, so a chunk never crosses a page or heading and citations stay exact. */
export async function chunkSections(sections: Section[]): Promise<Section[]> {
  const chunks: Section[] = [];
  for (const section of sections) {
    for (const text of await splitter.splitText(section.text)) {
      if (text.trim()) chunks.push({ ...section, text: text.trim() });
    }
  }
  return chunks;
}

/** Splits Markdown-style text on its headings. */
export function sectionsFromMarkdown(text: string): Section[] {
  const sections: Section[] = [];
  let heading: string | null = null;
  let lines: string[] = [];
  let inCode = false;
  const flush = () => {
    const body = lines.join('\n').trim();
    if (body) sections.push({ text: body, page: null, heading });
    lines = [];
  };
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) inCode = !inCode;
    const match = inCode ? null : /^#{1,6}\s+(.+)$/.exec(line);
    if (match) {
      flush();
      heading = match[1]!.trim().slice(0, 200);
    }
    lines.push(line);
  }
  flush();
  return sections;
}
