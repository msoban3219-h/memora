import { fileTypeFromBuffer } from 'file-type';
import multer from 'multer';
import type { MemoryType } from '@memora/shared';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';

export const uploadSingle = (field: string, maxMb = env.MAX_UPLOAD_MB) =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxMb * 1024 * 1024, files: 1, fields: 10, fieldSize: 10_000 },
  }).single(field);

const SIGNATURES: Record<string, MemoryType> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'image/png': 'image',
  'image/jpeg': 'image',
  'image/webp': 'image',
};
const unsupported = () =>
  new AppError(415, 'UNSUPPORTED_FILE', 'Upload a PDF, DOCX, PNG, JPG, WebP, TXT or MD file');

/** Decides the type from the file's bytes. The browser's declared type and extension are not trusted. */
export async function detectFile(
  buffer: Buffer,
  name: string,
): Promise<{ type: MemoryType; mimeType: string }> {
  if (buffer.length === 0) throw new AppError(422, 'EMPTY_FILE', 'This file is empty');
  const detected = await fileTypeFromBuffer(buffer);
  if (detected) {
    const type = SIGNATURES[detected.mime];
    if (!type) throw unsupported();
    if (type === 'docx') assertSafeZip(buffer);
    return { type, mimeType: detected.mime };
  }
  // Plain text has no signature, so require a text extension and valid UTF-8 without null bytes.
  if (!/\.(txt|md)$/i.test(name) || buffer.includes(0)) throw unsupported();
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new AppError(415, 'UNSUPPORTED_FILE', 'Text files must use UTF-8 encoding');
  }
  return { type: 'text', mimeType: name.toLowerCase().endsWith('.md') ? 'text/markdown' : 'text/plain' };
}

/** Rejects "zip bombs": small DOCX files that would unpack to an enormous size. */
export function assertSafeZip(buffer: Buffer, maxBytes = 200 * 1024 * 1024): void {
  const signature = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  let total = 0;
  let entries = 0;
  let at = buffer.indexOf(signature);
  while (at !== -1 && at + 46 <= buffer.length) {
    total += buffer.readUInt32LE(at + 24);
    if (++entries > 5000 || total > maxBytes) {
      throw new AppError(422, 'FILE_TOO_COMPLEX', 'This document is too large when unpacked');
    }
    at = buffer.indexOf(signature, at + 46);
  }
}
