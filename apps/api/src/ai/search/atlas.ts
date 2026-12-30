import { setTimeout as sleep } from 'node:timers/promises';
import { EMBEDDING_DIMENSIONS } from '../../config/env.js';
import { DocumentChunk } from '../../modules/memories/memory.model.js';
import { toBsonVector } from '../vectors.js';
import type { ChunkHit, SearchDriver, SearchFilters, TextQuery, VectorQuery } from './types.js';

export const VECTOR_INDEX = 'chunks_vector';
export const TEXT_INDEX = 'chunks_text';

export const atlasIndexes = [
  {
    name: VECTOR_INDEX,
    type: 'vectorSearch',
    definition: {
      fields: [
        // gemini-embedding-2 returns unit-length vectors, for which dotProduct equals cosine similarity.
        { type: 'vector', path: 'embedding', numDimensions: EMBEDDING_DIMENSIONS, similarity: 'dotProduct' },
        ...['userId', 'kind', 'memoryId', 'memoryType', 'category', 'memoryCreatedAt'].map((path) => ({
          type: 'filter',
          path,
        })),
      ],
    },
  },
  {
    name: TEXT_INDEX,
    type: 'search',
    definition: {
      mappings: {
        dynamic: false,
        fields: {
          text: { type: 'string', analyzer: 'lucene.english' },
          title: { type: 'string', analyzer: 'lucene.english' },
          tags: { type: 'string' },
          userId: { type: 'objectId' },
          memoryId: { type: 'objectId' },
          kind: { type: 'token' },
          memoryType: { type: 'token' },
          category: { type: 'token' },
          memoryCreatedAt: { type: 'date' },
        },
      },
    },
  },
];

/** Creates or updates both indexes and waits until they can answer queries. Safe to run again. */
export async function ensureSearchIndexes(log: (line: string) => void = () => undefined): Promise<void> {
  const chunks = DocumentChunk.collection;
  const list = async () =>
    (await chunks.listSearchIndexes().toArray()) as { name: string; queryable?: boolean; status?: string }[];
  const existing = new Set((await list()).map((index) => index.name));
  for (const index of atlasIndexes) {
    if (existing.has(index.name)) await chunks.updateSearchIndex(index.name, index.definition);
    else await chunks.createSearchIndex(index);
    log(`${index.name}: ${existing.has(index.name) ? 'updated' : 'created'}`);
  }
  const deadline = Date.now() + 5 * 60_000;
  for (;;) {
    const current = await list();
    const failed = current.find((index) => index.status === 'FAILED');
    if (failed) throw new Error(`${failed.name} could not be built. See the Atlas console.`);
    if (atlasIndexes.every(({ name }) => current.find((index) => index.name === name)?.queryable)) return;
    if (Date.now() > deadline) throw new Error('The indexes are still building. Check the Atlas console.');
    await sleep(2000);
  }
}

const fields = { _id: 0, chunkId: '$_id', memoryId: 1, version: 1, text: 1, page: 1, heading: 1 };

function vectorFilter({ type, category, memoryIds, from, to }: SearchFilters) {
  return {
    ...(type ? { memoryType: type } : {}),
    ...(category ? { category } : {}),
    ...(memoryIds ? { memoryId: { $in: memoryIds } } : {}),
    ...(from || to
      ? { memoryCreatedAt: { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) } }
      : {}),
  };
}
function textFilter({ type, category, memoryIds, from, to }: SearchFilters) {
  return [
    ...(type ? [{ equals: { path: 'memoryType', value: type } }] : []),
    ...(category ? [{ equals: { path: 'category', value: category } }] : []),
    ...(memoryIds ? [{ in: { path: 'memoryId', value: memoryIds } }] : []),
    ...(from || to
      ? [{ range: { path: 'memoryCreatedAt', ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }]
      : []),
  ];
}

export const atlasSearch: SearchDriver = {
  async vector({ userId, vector, kind, filters, limit }: VectorQuery) {
    const rows = await DocumentChunk.aggregate<ChunkHit>([
      {
        $vectorSearch: {
          index: VECTOR_INDEX,
          path: 'embedding',
          queryVector: toBsonVector(vector),
          numCandidates: Math.min(limit * 20, 10_000),
          limit,
          filter: { userId, kind, ...vectorFilter(filters) },
        },
      },
      { $project: { ...fields, score: { $meta: 'vectorSearchScore' } } },
    ] as never);
    // Atlas reports (1 + similarity) / 2. Convert back so both drivers use the same scale.
    return rows.map((row) => ({ ...row, score: row.score * 2 - 1 }));
  },

  async text({ userId, query, filters, limit }: TextQuery) {
    return DocumentChunk.aggregate<ChunkHit>([
      {
        $search: {
          index: TEXT_INDEX,
          compound: {
            filter: [
              { equals: { path: 'userId', value: userId } },
              { equals: { path: 'kind', value: 'chunk' } },
              ...textFilter(filters),
            ],
            should: [
              { text: { query, path: 'title', score: { boost: { value: 6 } } } },
              { text: { query, path: 'tags', score: { boost: { value: 4 } } } },
              { text: { query, path: 'text' } },
            ],
            minimumShouldMatch: 1,
          },
        },
      },
      { $limit: limit },
      { $project: { ...fields, score: { $meta: 'searchScore' } } },
    ] as never);
  },
};
