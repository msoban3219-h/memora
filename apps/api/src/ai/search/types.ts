import type { Types } from 'mongoose';
import type { MemoryType } from '@memora/shared';

export interface SearchFilters {
  type?: MemoryType;
  category?: string;
  from?: Date;
  to?: Date;
  memoryIds?: Types.ObjectId[];
}
export interface ChunkHit {
  chunkId: Types.ObjectId;
  memoryId: Types.ObjectId;
  version: number;
  text: string;
  page: number | null;
  heading: string | null;
  /** Cosine similarity for vector hits. Relevance on an engine-specific scale for text hits. */
  score: number;
}
export interface VectorQuery {
  userId: Types.ObjectId;
  vector: number[];
  kind: 'chunk' | 'summary';
  filters: SearchFilters;
  limit: number;
}
export interface TextQuery {
  userId: Types.ObjectId;
  query: string;
  filters: SearchFilters;
  limit: number;
}
/** userId is part of every query type, so a search without a tenant cannot be written. */
export interface SearchDriver {
  vector(query: VectorQuery): Promise<ChunkHit[]>;
  text(query: TextQuery): Promise<ChunkHit[]>;
}
