import { once } from 'node:events';
import type { Response } from 'express';
import { Memory, type MemoryDoc } from './memory.model.js';

function toMarkdown(memory: MemoryDoc): string {
  const meta = [
    `- Type: ${memory.type}`,
    memory.category && `- Category: ${memory.category}`,
    memory.tags.length && `- Tags: ${memory.tags.join(', ')}`,
    memory.sourceUrl && `- Source: ${memory.sourceUrl}`,
    `- Saved: ${memory.createdAt.toISOString()}`,
  ].filter(Boolean);
  return `# ${memory.title}\n\n${meta.join('\n')}\n\n${memory.description ? `> ${memory.description}\n\n` : ''}${memory.content}\n\n---\n\n`;
}
const toJson = (memory: MemoryDoc) => ({
  id: memory.id as string,
  type: memory.type,
  title: memory.title,
  description: memory.description,
  category: memory.category,
  tags: memory.tags,
  sourceUrl: memory.sourceUrl,
  favorite: memory.isFavorite,
  archived: Boolean(memory.archivedAt),
  createdAt: memory.createdAt,
  updatedAt: memory.updatedAt,
  content: memory.content,
});

/** Streams one memory at a time, so exporting a large library does not fill the server's memory. */
export async function streamExport(
  userId: string,
  format: 'markdown' | 'json',
  res: Response,
): Promise<void> {
  const json = format === 'json';
  const date = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', json ? 'application/json; charset=utf-8' : 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="memora-${date}.${json ? 'json' : 'md'}"`);
  const write = async (text: string) => {
    if (!res.write(text) && !res.destroyed) await Promise.race([once(res, 'drain'), once(res, 'close')]);
  };
  let first = true;
  if (json) await write('[');
  for await (const memory of Memory.find({ userId, deletedAt: null }).sort({ createdAt: 1 }).cursor()) {
    if (res.destroyed) return;
    await write(json ? `${first ? '' : ','}\n${JSON.stringify(toJson(memory))}` : toMarkdown(memory));
    first = false;
  }
  res.end(json ? '\n]\n' : undefined);
}
