import type { Types } from 'mongoose';
import { env } from '../../config/env.js';
import { Memory } from '../../modules/memories/memory.model.js';
import { atlasSearch } from './atlas.js';
import { localSearch } from './local.js';
import type { ChunkHit, SearchDriver } from './types.js';

export type * from './types.js';
export const searchDriver: SearchDriver = env.SEARCH_DRIVER === 'atlas' ? atlasSearch : localSearch;

/**
 * Final check against live data. Search indexes update shortly after a write, so a hit may point to a
 * memory that was just deleted or re-indexed. This also re-checks ownership.
 */
export async function keepLiveHits(userId: Types.ObjectId, hits: ChunkHit[]): Promise<ChunkHit[]> {
  if (hits.length === 0) return [];
  const live = await Memory.find({ userId, _id: { $in: hits.map((hit) => hit.memoryId) }, deletedAt: null })
    .select('indexedVersion')
    .lean();
  const versions = new Map(live.map((memory) => [memory._id.toString(), memory.indexedVersion]));
  return hits.filter((hit) => versions.get(hit.memoryId.toString()) === hit.version);
}
