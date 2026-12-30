import { DocumentChunk, type ChunkFields } from '../../modules/memories/memory.model.js';
import { cosine, fromBsonVector } from '../vectors.js';
import type { ChunkHit, SearchDriver, SearchFilters, TextQuery, VectorQuery } from './types.js';

function toMongoFilter(filters: SearchFilters): Record<string, unknown> {
  return {
    ...(filters.type ? { memoryType: filters.type } : {}),
    ...(filters.category ? { category: filters.category } : {}),
    ...(filters.memoryIds ? { memoryId: { $in: filters.memoryIds } } : {}),
    ...(filters.from || filters.to
      ? {
          memoryCreatedAt: {
            ...(filters.from ? { $gte: filters.from } : {}),
            ...(filters.to ? { $lte: filters.to } : {}),
          },
        }
      : {}),
  };
}
const toHit = (chunk: ChunkFields, score: number): ChunkHit => ({
  chunkId: chunk._id,
  memoryId: chunk.memoryId,
  version: chunk.version,
  text: chunk.text,
  page: chunk.page,
  heading: chunk.heading,
  score,
});

/**
 * Works on any MongoDB, without Atlas. It compares the query with every chunk the user owns, which is
 * exact but slows down linearly. Good for development and small libraries; use the Atlas driver beyond that.
 */
export const localSearch: SearchDriver = {
  async vector({ userId, vector, kind, filters, limit }: VectorQuery) {
    const best: ChunkHit[] = [];
    const cursor = DocumentChunk.find({
      userId,
      kind,
      embedding: { $exists: true },
      ...toMongoFilter(filters),
    })
      .select('+embedding')
      .lean<ChunkFields[]>()
      .cursor({ batchSize: 200 });
    for await (const chunk of cursor) {
      const embedding = fromBsonVector(chunk.embedding);
      if (embedding?.length !== vector.length) continue;
      const score = cosine(vector, embedding);
      if (best.length < limit || score > best[best.length - 1]!.score) {
        best.push(toHit(chunk, score));
        best.sort((a, b) => b.score - a.score);
        best.length = Math.min(best.length, limit);
      }
    }
    return best;
  },

  async text({ userId, query, filters, limit }: TextQuery) {
    const rows = await DocumentChunk.find(
      { userId, kind: 'chunk', $text: { $search: query }, ...toMongoFilter(filters) },
      { score: { $meta: 'textScore' } },
    )
      .sort({ score: { $meta: 'textScore' } })
      .limit(limit)
      .lean<(ChunkFields & { score: number })[]>();
    return rows.map((row) => toHit(row, row.score));
  },
};
