import { Schema, Types, model, type HydratedDocument } from 'mongoose';
import { MEMORY_STATUSES, MEMORY_TYPES, type MemoryStatus, type MemoryType } from '@memora/shared';
import { tenantGuard } from '../../utils/tenant.js';

const { ObjectId } = Schema.Types;
export const TITLE_COLLATION = { locale: 'en', strength: 2 } as const;

export interface AiMetadata {
  summary: string;
  category: string;
  tags: string[];
  keywords: string[];
}
export interface MemoryFields {
  userId: Types.ObjectId;
  type: MemoryType;
  title: string;
  /** True while the title is a placeholder that extraction may replace. */
  titleFromSource: boolean;
  description: string;
  content: string;
  contentTruncated: boolean;
  /** Short preview, stored so that lists never load full content. */
  excerpt: string;
  category: string;
  tags: string[];
  collectionIds: Types.ObjectId[];
  sourceUrl: string | null;
  siteName: string | null;
  status: MemoryStatus;
  processingError: string | null;
  /** Incremented for every indexing request. Only the newest request may publish its chunks. */
  pendingVersion: number;
  /** The chunk version that search is allowed to return. */
  indexedVersion: number;
  /** The chunk version that has embeddings. Equal to indexedVersion when semantic search is ready. */
  embeddedVersion: number;
  contentHash: string;
  ai: AiMetadata | null;
  isFavorite: boolean;
  archivedAt: Date | null;
  deletedAt: Date | null;
  purgeRequestedAt: Date | null;
  versionCount: number;
  viewCount: number;
  lastViewedAt: Date | null;
  contentEditedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export type MemoryDoc = HydratedDocument<MemoryFields>;

const memorySchema = new Schema<MemoryFields>(
  {
    userId: { type: ObjectId, required: true, immutable: true },
    type: { type: String, enum: MEMORY_TYPES, required: true, immutable: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    titleFromSource: { type: Boolean, default: false },
    description: { type: String, default: '', maxlength: 1000 },
    content: { type: String, default: '' },
    contentTruncated: { type: Boolean, default: false },
    excerpt: { type: String, default: '' },
    category: { type: String, default: '', maxlength: 60 },
    tags: { type: [String], default: [] },
    collectionIds: { type: [ObjectId], default: [] },
    sourceUrl: { type: String, default: null },
    siteName: { type: String, default: null },
    status: { type: String, enum: MEMORY_STATUSES, default: 'uploaded' },
    processingError: { type: String, default: null },
    pendingVersion: { type: Number, default: 1 },
    indexedVersion: { type: Number, default: 0 },
    embeddedVersion: { type: Number, default: 0 },
    contentHash: { type: String, default: '' },
    ai: {
      type: new Schema<AiMetadata>(
        { summary: String, category: String, tags: [String], keywords: [String] },
        { _id: false },
      ),
      default: null,
    },
    isFavorite: { type: Boolean, default: false },
    archivedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
    purgeRequestedAt: { type: Date, default: null },
    versionCount: { type: Number, default: 0 },
    viewCount: { type: Number, default: 0 },
    lastViewedAt: { type: Date, default: null },
    contentEditedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
memorySchema.index({ userId: 1, deletedAt: 1, createdAt: -1, _id: -1 });
memorySchema.index({ userId: 1, deletedAt: 1, updatedAt: -1, _id: -1 });
memorySchema.index({ userId: 1, deletedAt: 1, title: 1, _id: 1 }, { collation: TITLE_COLLATION });
memorySchema.index({ userId: 1, tags: 1 });
memorySchema.index({ userId: 1, collectionIds: 1 });
memorySchema.index({ userId: 1, contentHash: 1 });
memorySchema.index({ deletedAt: 1 }, { partialFilterExpression: { deletedAt: { $type: 'date' } } });
memorySchema.plugin(tenantGuard);
export const Memory = model('Memory', memorySchema);

export interface DocumentFields {
  userId: Types.ObjectId;
  memoryId: Types.ObjectId;
  storageKey: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  pageCount: number | null;
  ocrPages: number;
}
const documentSchema = new Schema<DocumentFields>(
  {
    userId: { type: ObjectId, required: true, index: true },
    memoryId: { type: ObjectId, required: true, unique: true },
    storageKey: { type: String, required: true, unique: true },
    originalName: { type: String, required: true, maxlength: 255 },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    checksum: { type: String, required: true },
    pageCount: { type: Number, default: null },
    ocrPages: { type: Number, default: 0 },
  },
  { timestamps: true },
);
documentSchema.plugin(tenantGuard);
// Named StoredDocument because "Document" is already a Mongoose and browser type.
export const StoredDocument = model('Document', documentSchema);

export interface ChunkFields {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  memoryId: Types.ObjectId;
  /** "summary" is one averaged vector per memory, used for related memories and duplicates. */
  kind: 'chunk' | 'summary';
  version: number;
  index: number;
  text: string;
  page: number | null;
  heading: string | null;
  embedding?: unknown;
  embeddingModel?: string;
  title: string;
  tags: string[];
  memoryType: MemoryType;
  category: string;
  memoryCreatedAt: Date;
}
const chunkSchema = new Schema<ChunkFields>({
  userId: { type: ObjectId, required: true },
  memoryId: { type: ObjectId, required: true },
  kind: { type: String, enum: ['chunk', 'summary'], required: true },
  version: { type: Number, required: true },
  index: { type: Number, required: true },
  text: { type: String, default: '' },
  page: { type: Number, default: null },
  heading: { type: String, default: null },
  // BSON float32 vector: about 3 KB instead of about 9 KB for an array of doubles.
  embedding: { type: Schema.Types.Mixed, select: false },
  embeddingModel: { type: String },
  title: { type: String, default: '' },
  tags: { type: [String], default: [] },
  memoryType: { type: String, enum: MEMORY_TYPES, required: true },
  category: { type: String, default: '' },
  memoryCreatedAt: { type: Date, required: true },
});
chunkSchema.index({ memoryId: 1, version: 1, kind: 1, index: 1 }, { unique: true });
chunkSchema.index(
  { userId: 1, title: 'text', tags: 'text', text: 'text' },
  { weights: { title: 6, tags: 4, text: 1 }, name: 'chunk_text', default_language: 'english' },
);
chunkSchema.index({ userId: 1, kind: 1 });
chunkSchema.plugin(tenantGuard);
export const DocumentChunk = model('DocumentChunk', chunkSchema);

export interface VersionFields {
  userId: Types.ObjectId;
  memoryId: Types.ObjectId;
  version: number;
  title: string;
  description: string;
  content: string;
  tags: string[];
  createdAt: Date;
}
const versionSchema = new Schema<VersionFields>(
  {
    userId: { type: ObjectId, required: true, index: true },
    memoryId: { type: ObjectId, required: true },
    version: { type: Number, required: true },
    title: String,
    description: String,
    content: String,
    tags: [String],
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
versionSchema.index({ memoryId: 1, version: -1 }, { unique: true });
versionSchema.plugin(tenantGuard);
export const MemoryVersion = model('MemoryVersion', versionSchema);

export interface ProcessingJobFields {
  userId: Types.ObjectId;
  memoryId: Types.ObjectId;
  version: number;
  state: 'queued' | 'running' | 'completed' | 'failed' | 'superseded';
  attempts: number;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
const jobSchema = new Schema<ProcessingJobFields>(
  {
    userId: { type: ObjectId, required: true, index: true },
    memoryId: { type: ObjectId, required: true },
    version: { type: Number, required: true },
    state: {
      type: String,
      enum: ['queued', 'running', 'completed', 'failed', 'superseded'],
      default: 'queued',
    },
    attempts: { type: Number, default: 0 },
    error: { type: String, default: null },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
jobSchema.index({ memoryId: 1, createdAt: -1 });
jobSchema.index({ state: 1, updatedAt: 1 });
// Finished job records are only useful for recent troubleshooting.
jobSchema.index({ finishedAt: 1 }, { expireAfterSeconds: 30 * 86_400 });
jobSchema.plugin(tenantGuard);
export const ProcessingJob = model('ProcessingJob', jobSchema);
