import { Memory, DocumentChunk, MemoryVersion, ProcessingJob, StoredDocument } from './memory.model.js';
import { getStorage } from '../files/storage.js';
import { Collection, Tag } from '../collections/collection.model.js';
import { Conversation, Message } from '../conversations/conversation.model.js';
import { Insight } from '../insights/insight.model.js';
import { Notification } from '../notifications/notification.model.js';
import { SharedMemory } from '../sharing/share.model.js';
import { UsageRecord } from '../usage/usage.model.js';
import { AuthToken, Session } from '../auth/session.model.js';
import { User } from '../users/user.model.js';
import { reprocess } from './memory.service.js';

export const TRASH_DAYS = 30;

/** Deletes a memory and everything made from it. The memory goes last, so a failed run can be repeated. */
export async function purgeMemory(userId: string, memoryId: string): Promise<void> {
  const memory = await Memory.findOne({ _id: memoryId, userId, deletedAt: { $ne: null } });
  if (!memory) return;
  const document = await StoredDocument.findOne({ userId, memoryId });
  if (document) await getStorage().delete(document.storageKey);
  const owned = { userId, memoryId };
  await Promise.all([
    DocumentChunk.deleteMany(owned),
    MemoryVersion.deleteMany(owned),
    ProcessingJob.deleteMany(owned),
    SharedMemory.deleteMany(owned),
    Notification.deleteMany(owned),
    // Old answers keep their text, but the quotes copied from this memory are removed.
    Message.updateMany(
      { userId, 'citations.memoryId': memory._id },
      { $set: { 'citations.$[item].quote': '', 'citations.$[item].title': 'Deleted memory' } },
      { arrayFilters: [{ 'item.memoryId': memory._id }] },
    ),
    Conversation.updateMany({ userId, memoryIds: memory._id }, { $pull: { memoryIds: memory._id } }),
  ]);
  await StoredDocument.deleteMany(owned);
  await Memory.deleteOne({ _id: memoryId, userId });
}

export async function purgeUser(userId: string): Promise<void> {
  const user = await User.findOne({ _id: userId, deletedAt: { $ne: null } });
  if (!user) return;
  for await (const document of StoredDocument.find({ userId }).cursor()) {
    await getStorage().delete(document.storageKey);
  }
  if (user.avatarKey) await getStorage().delete(user.avatarKey);
  const owned = { userId };
  await Promise.all([
    DocumentChunk.deleteMany(owned),
    MemoryVersion.deleteMany(owned),
    ProcessingJob.deleteMany(owned),
    SharedMemory.deleteMany(owned),
    Notification.deleteMany(owned),
    Message.deleteMany(owned),
    Conversation.deleteMany(owned),
    Insight.deleteMany(owned),
    UsageRecord.deleteMany(owned),
    Collection.deleteMany(owned),
    Tag.deleteMany(owned),
    AuthToken.deleteMany(owned),
    Session.deleteMany(owned),
    StoredDocument.deleteMany(owned),
    Memory.deleteMany(owned),
  ]);
  await User.deleteOne({ _id: userId });
}

/** Removes everything AI produced. Chunk text stays, so keyword search keeps working. */
export async function eraseAiData(userId: string): Promise<void> {
  await Promise.all([
    DocumentChunk.deleteMany({ userId, kind: 'summary' }),
    DocumentChunk.updateMany({ userId }, { $unset: { embedding: 1, embeddingModel: 1 } }),
    Memory.updateMany({ userId }, { ai: null, embeddedVersion: 0 }, { timestamps: false }),
    Insight.deleteMany({ userId }),
  ]);
}

/** After AI is turned on: index everything that has no embeddings yet. */
export async function requestReindexAll(userId: string): Promise<void> {
  const pending = await Memory.find({
    userId,
    deletedAt: null,
    status: { $in: ['completed', 'failed'] },
    $expr: { $or: [{ $eq: ['$indexedVersion', 0] }, { $ne: ['$embeddedVersion', '$indexedVersion'] }] },
  }).select('_id');
  for (const memory of pending) await reprocess(userId, memory.id as string);
}
