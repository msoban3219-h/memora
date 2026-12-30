import path from 'node:path';
import { Types, type ClientSession } from 'mongoose';
import {
  EDITABLE_CONTENT_TYPES,
  type CreateMemoryInput,
  type ListMemoriesInput,
  type MemoryDetailDto,
  type MemoryListItemDto,
  type UpdateMemoryInput,
} from '@memora/shared';
import { assertFetchable } from '../../ai/extraction/safeFetch.js';
import { transaction } from '../../config/database.js';
import { enqueue } from '../../jobs/queue.js';
import { afterCursor, encodeCursor } from '../../utils/cursor.js';
import { sha256 } from '../../utils/crypto.js';
import { AppError, conflict, notFound, unprocessable } from '../../utils/errors.js';
import { Page } from '../../utils/route.js';
import { excerpt } from '../../utils/text.js';
import { Collection, Tag } from '../collections/collection.model.js';
import { getStorage } from '../files/storage.js';
import { detectFile } from '../files/upload.js';
import { LIST_FIELDS, toListItem } from './memory.dto.js';
import {
  DocumentChunk,
  Memory,
  MemoryVersion,
  ProcessingJob,
  StoredDocument,
  TITLE_COLLATION,
  type MemoryDoc,
  type MemoryFields,
} from './memory.model.js';

const KEEP_VERSIONS = 20;

/** Loads a memory the user owns. Someone else's id behaves exactly like one that does not exist. */
export async function getOwned(
  userId: string,
  id: string,
  options: { trashed?: boolean } = {},
): Promise<MemoryDoc> {
  const memory = await Memory.findOne({
    _id: id,
    userId,
    purgeRequestedAt: null,
    deletedAt: options.trashed ? { $ne: null } : null,
  });
  if (!memory) throw notFound('Memory');
  return memory;
}

async function assertOwnCollections(userId: string, ids: string[]): Promise<void> {
  const unique = [...new Set(ids)];
  if (
    unique.length &&
    (await Collection.countDocuments({ userId, _id: { $in: unique } })) !== unique.length
  ) {
    throw unprocessable('One of the collections does not exist', 'collectionIds');
  }
}

export async function saveTags(userId: string, tags: string[], session?: ClientSession): Promise<void> {
  if (tags.length === 0) return;
  const owner = new Types.ObjectId(userId);
  await Tag.bulkWrite(
    tags.map((name) => ({
      updateOne: {
        filter: { userId: owner, name },
        update: { $setOnInsert: { userId: owner, name } },
        upsert: true,
      },
    })),
    { session },
  );
}

/** Records the job in the same transaction as the change that needs it. The sweep recovers lost messages. */
async function createJob(memory: MemoryDoc, session: ClientSession): Promise<string> {
  const [job] = await ProcessingJob.create(
    [{ userId: memory.userId, memoryId: memory._id, version: memory.pendingVersion }],
    { session },
  );
  return job!.id as string;
}
const startJob = (userId: string, jobId: string) => enqueue('ingest', { userId, jobId }, jobId);

export async function createMemory(userId: string, input: CreateMemoryInput): Promise<MemoryDetailDto> {
  await assertOwnCollections(userId, input.collectionIds);
  const fields: Partial<MemoryFields> = {
    type: input.type,
    description: input.description,
    category: input.category,
    tags: input.tags,
    collectionIds: input.collectionIds.map((id) => new Types.ObjectId(id)),
  };
  if (input.type === 'url') {
    let url: URL;
    try {
      url = assertFetchable(input.sourceUrl);
    } catch (error) {
      throw unprocessable((error as Error).message, 'sourceUrl');
    }
    Object.assign(fields, {
      sourceUrl: url.href,
      siteName: url.hostname.replace(/^www\./, ''),
      title: input.title ?? url.hostname,
      titleFromSource: !input.title,
    });
  } else {
    Object.assign(fields, {
      title: input.title,
      content: input.content,
      excerpt: excerpt(input.content),
      contentHash: sha256(input.content),
    });
  }
  const { memory, jobId } = await transaction(async (session) => {
    const [created] = await Memory.create([{ ...fields, userId }], { session });
    await saveTags(userId, input.tags, session);
    return { memory: created!, jobId: await createJob(created!, session) };
  });
  await startJob(userId, jobId);
  return toDetail(memory);
}

export async function createFromFile(
  userId: string,
  file: { buffer: Buffer; originalname: string } | undefined,
  input: { title?: string; description?: string; category?: string },
): Promise<MemoryDetailDto> {
  if (!file) throw unprocessable('Choose a file to upload', 'file');
  // Multer reads file names as latin1; browsers send UTF-8.
  const originalName =
    path.basename(Buffer.from(file.originalname, 'latin1').toString('utf8')).slice(0, 255) || 'file';
  const { type, mimeType } = await detectFile(file.buffer, originalName);
  const checksum = sha256(file.buffer);
  const memoryId = new Types.ObjectId();
  const storageKey = `users/${userId}/${memoryId.toString()}`;
  await getStorage().put(storageKey, file.buffer, mimeType);
  try {
    const { memory, jobId } = await transaction(async (session) => {
      const [created] = await Memory.create(
        [
          {
            _id: memoryId,
            userId,
            type,
            title: input.title ?? (path.parse(originalName).name.slice(0, 200) || 'Untitled file'),
            description: input.description ?? '',
            category: input.category ?? '',
            contentHash: checksum,
          },
        ],
        { session },
      );
      await StoredDocument.create(
        [{ userId, memoryId, storageKey, originalName, mimeType, sizeBytes: file.buffer.length, checksum }],
        { session },
      );
      return { memory: created!, jobId: await createJob(created!, session) };
    });
    await startJob(userId, jobId);
    return toDetail(memory);
  } catch (error) {
    await getStorage()
      .delete(storageKey)
      .catch(() => undefined);
    throw error;
  }
}

export async function toDetail(memory: MemoryDoc): Promise<MemoryDetailDto> {
  const userId = memory.userId;
  const [document, duplicate] = await Promise.all([
    StoredDocument.findOne({ userId, memoryId: memory._id }),
    memory.contentHash
      ? Memory.findOne({
          userId,
          contentHash: memory.contentHash,
          _id: { $ne: memory._id },
          deletedAt: null,
        }).select('title')
      : null,
  ]);
  return {
    ...toListItem(memory),
    content: memory.content,
    contentTruncated: memory.contentTruncated,
    file: document
      ? {
          name: document.originalName,
          mimeType: document.mimeType,
          sizeBytes: document.sizeBytes,
          pageCount: document.pageCount,
        }
      : null,
    ai: memory.ai
      ? {
          summary: memory.ai.summary,
          category: memory.ai.category,
          tags: [...memory.ai.tags],
          keywords: [...memory.ai.keywords],
        }
      : null,
    semanticReady: memory.indexedVersion > 0 && memory.embeddedVersion === memory.indexedVersion,
    duplicateOf: duplicate ? { id: duplicate.id as string, title: duplicate.title } : null,
  };
}

export async function viewMemory(userId: string, id: string): Promise<MemoryDetailDto> {
  const memory = await getOwned(userId, id);
  await Memory.updateOne(
    { _id: id, userId },
    { $inc: { viewCount: 1 }, lastViewedAt: new Date() },
    { timestamps: false },
  );
  return toDetail(memory);
}

const SORT = {
  recent: { field: 'createdAt', direction: -1 },
  updated: { field: 'updatedAt', direction: -1 },
  title: { field: 'title', direction: 1 },
} as const;

export async function listMemories(
  userId: string,
  input: ListMemoriesInput,
): Promise<Page<MemoryListItemDto>> {
  const { field, direction } = SORT[input.sort];
  const filter = {
    userId,
    deletedAt: null,
    archivedAt: input.archived ? { $ne: null } : null,
    ...(input.type ? { type: input.type } : {}),
    ...(input.category ? { category: input.category } : {}),
    ...(input.tag ? { tags: input.tag } : {}),
    ...(input.collectionId ? { collectionIds: input.collectionId } : {}),
    ...(input.favorite !== undefined ? { isFavorite: input.favorite } : {}),
    ...(input.from || input.to
      ? {
          createdAt: { ...(input.from ? { $gte: input.from } : {}), ...(input.to ? { $lte: input.to } : {}) },
        }
      : {}),
    ...(input.cursor ? { $and: [afterCursor(field, input.cursor, direction)] } : {}),
  };
  const query = Memory.find(filter)
    .select(LIST_FIELDS)
    .sort({ [field]: direction, _id: direction })
    .limit(input.limit + 1);
  if (input.sort === 'title') query.collation(TITLE_COLLATION);
  return toPage(await query, input.limit, field);
}

function toPage(rows: MemoryDoc[], limit: number, field: 'createdAt' | 'updatedAt' | 'title' | 'deletedAt') {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  const next = rows.length > limit && last ? encodeCursor(last[field]!, last._id) : null;
  return new Page(items.map(toListItem), next);
}

export async function listTrash(userId: string, limit: number, cursor?: string) {
  const rows = await Memory.find({
    userId,
    deletedAt: { $ne: null },
    purgeRequestedAt: null,
    ...(cursor ? { $and: [afterCursor('deletedAt', cursor, -1)] } : {}),
  })
    .select(LIST_FIELDS)
    .sort({ deletedAt: -1, _id: -1 })
    .limit(limit + 1);
  return toPage(rows, limit, 'deletedAt');
}

export async function updateMemory(
  userId: string,
  id: string,
  input: UpdateMemoryInput,
): Promise<MemoryDetailDto> {
  if (input.collectionIds) await assertOwnCollections(userId, input.collectionIds);
  const result = await transaction(async (session) => {
    const memory = await Memory.findOne({ _id: id, userId, deletedAt: null }, null, { session });
    if (!memory) throw notFound('Memory');
    if (input.content !== undefined && !EDITABLE_CONTENT_TYPES.includes(memory.type)) {
      throw unprocessable('Text from files and links cannot be edited', 'content');
    }
    if (
      input.content !== undefined &&
      memory.indexedVersion === 0 &&
      memory.status !== 'failed' &&
      !memory.content
    ) {
      throw conflict('This file is still being read. Try again in a moment.', 'STILL_PROCESSING');
    }
    const contentChanged = input.content !== undefined && input.content !== memory.content;
    const textChanged =
      contentChanged ||
      (input.title !== undefined && input.title !== memory.title) ||
      (input.description !== undefined && input.description !== memory.description);
    if (textChanged) await snapshot(memory, session);

    memory.set({ ...input, ...(input.title ? { titleFromSource: false } : {}) });
    if (textChanged) memory.contentEditedAt = new Date();
    let jobId: string | null = null;
    if (contentChanged) {
      memory.excerpt = excerpt(memory.content);
      memory.contentHash = sha256(memory.content);
      memory.pendingVersion += 1;
      memory.status = 'uploaded';
      memory.processingError = null;
      jobId = await createJob(memory, session);
    }
    await memory.save({ session });
    await syncChunkMetadata(memory, session);
    if (input.tags) await saveTags(userId, input.tags, session);
    return { memory, jobId };
  });
  if (result.jobId) await startJob(userId, result.jobId);
  return toDetail(result.memory);
}

async function syncChunkMetadata(memory: MemoryDoc, session: ClientSession): Promise<void> {
  await DocumentChunk.updateMany(
    { userId: memory.userId, memoryId: memory._id },
    { title: memory.title, tags: memory.tags, category: memory.category },
    { session },
  );
}

async function snapshot(memory: MemoryDoc, session: ClientSession): Promise<void> {
  const { userId, _id: memoryId } = memory;
  memory.versionCount += 1;
  await MemoryVersion.create(
    [
      {
        userId,
        memoryId,
        version: memory.versionCount,
        title: memory.title,
        description: memory.description,
        // Text extracted from files cannot be edited, so storing it again in every version is pointless.
        content: EDITABLE_CONTENT_TYPES.includes(memory.type) ? memory.content : '',
        tags: memory.tags,
      },
    ],
    { session },
  );
  await MemoryVersion.deleteMany(
    { userId, memoryId, version: { $lte: memory.versionCount - KEEP_VERSIONS } },
    { session },
  );
}

export async function restoreVersion(userId: string, id: string, version: number): Promise<MemoryDetailDto> {
  const memory = await getOwned(userId, id);
  const saved = await MemoryVersion.findOne({ userId, memoryId: id, version });
  if (!saved) throw notFound('Version');
  return updateMemory(userId, id, {
    title: saved.title,
    description: saved.description,
    tags: [...saved.tags],
    ...(EDITABLE_CONTENT_TYPES.includes(memory.type) && saved.content ? { content: saved.content } : {}),
  });
}

export async function setFlag(
  userId: string,
  id: string,
  flag: 'favorite' | 'archive',
  value: boolean,
): Promise<void> {
  const update = flag === 'favorite' ? { isFavorite: value } : { archivedAt: value ? new Date() : null };
  const result = await Memory.updateOne({ _id: id, userId, deletedAt: null }, update, { timestamps: false });
  if (!result.matchedCount) throw notFound('Memory');
}

export async function moveToTrash(userId: string, id: string): Promise<void> {
  const result = await Memory.updateOne(
    { _id: id, userId, deletedAt: null },
    { deletedAt: new Date() },
    { timestamps: false },
  );
  if (!result.matchedCount) throw notFound('Memory');
}

export async function restoreFromTrash(userId: string, id: string): Promise<MemoryDetailDto> {
  const memory = await getOwned(userId, id, { trashed: true });
  memory.deletedAt = null;
  // Processing stops when a memory is deleted, so an unfinished one has to start again.
  const unfinished = memory.status !== 'completed' && memory.status !== 'failed';
  await memory.save({ timestamps: false });
  if (unfinished) await reprocess(userId, id);
  return toDetail(await getOwned(userId, id));
}

export async function deletePermanently(userId: string, id: string): Promise<void> {
  const result = await Memory.updateOne(
    { _id: id, userId, deletedAt: { $ne: null }, purgeRequestedAt: null },
    { purgeRequestedAt: new Date() },
    { timestamps: false },
  );
  if (!result.matchedCount) throw notFound('Memory');
  await enqueue('purge-memory', { userId, memoryId: id }, id);
}

/** Starts processing again under a new version. The current chunks stay searchable until it succeeds. */
export async function reprocess(userId: string, id: string): Promise<void> {
  const jobId = await transaction(async (session) => {
    const memory = await Memory.findOneAndUpdate(
      { _id: id, userId, deletedAt: null },
      { $inc: { pendingVersion: 1 }, status: 'uploaded', processingError: null },
      { session, returnDocument: 'after', timestamps: false },
    );
    if (!memory) throw notFound('Memory');
    return createJob(memory, session);
  });
  await startJob(userId, jobId);
}

export async function retry(userId: string, id: string): Promise<void> {
  const memory = await getOwned(userId, id);
  if (memory.status !== 'failed')
    throw new AppError(409, 'NOT_FAILED', 'Only failed processing can be retried');
  await reprocess(userId, id);
}

export async function getFileUrl(userId: string, id: string): Promise<string> {
  await getOwned(userId, id);
  const document = await StoredDocument.findOne({ userId, memoryId: id });
  if (!document) throw notFound('File');
  return getStorage().signedUrl(document.storageKey, {
    contentType: document.mimeType.startsWith('text/') ? 'text/plain; charset=utf-8' : document.mimeType,
    downloadName: document.originalName,
  });
}
