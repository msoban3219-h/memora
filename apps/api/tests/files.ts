import { Document, HeadingLevel, Packer, Paragraph } from 'docx';
import { PDFDocument, StandardFonts } from 'pdf-lib';

/** Builds a real PDF. A page given as null has no text layer, like a scan. */
export async function makePdf(pages: (string | null)[]): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = pdf.addPage([595, 842]);
    if (text === null) page.drawRectangle({ x: 50, y: 700, width: 200, height: 40 });
    else page.drawText(text, { x: 50, y: 780, size: 12, font, maxWidth: 480, lineHeight: 16 });
  }
  return Buffer.from(await pdf.save());
}
export async function makeDocx(sections: { heading: string; text: string }[]): Promise<Buffer> {
  const doc = new Document({
    sections: [
      {
        children: sections.flatMap(({ heading, text }) => [
          new Paragraph({ text: heading, heading: HeadingLevel.HEADING_1 }),
          new Paragraph(text),
        ]),
      },
    ],
  });
  return Packer.toBuffer(doc);
}
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
