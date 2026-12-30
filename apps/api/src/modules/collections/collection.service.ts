import { Types } from 'mongoose';
import type { CollectionDetailDto, CollectionDto, CollectionInput, MemoryType, TagDto } from '@memora/shared';
import { transaction } from '../../config/database.js';
import { notFound } from '../../utils/errors.js';
import { Conversation } from '../conversations/conversation.model.js';
import { DocumentChunk, Memory } from '../memories/memory.model.js';
import { Collection, Tag, type CollectionFields } from './collection.model.js';

const toDto = (item: CollectionFields & { id?: string }, memoryCount: number): CollectionDto => ({
  id: item.id ?? '',
  name: item.name,
  description: item.description,
  color: item.color,
  memoryCount,
  createdAt: item.createdAt.toISOString(),
  updatedAt: item.updatedAt.toISOString(),
});

export async function getOwnedCollection(userId: string, id: string) {
  const collection = await Collection.findOne({ _id: id, userId });
  if (!collection) throw notFound('Collection');
  return collection;
}

export async function listCollections(userId: string): Promise<CollectionDto[]> {
  const [items, counts] = await Promise.all([
    Collection.find({ userId }).sort({ updatedAt: -1 }),
    Memory.aggregate<{ _id: Types.ObjectId; count: number }>([
      {
        $match: { userId: new Types.ObjectId(userId), deletedAt: null, 'collectionIds.0': { $exists: true } },
      },
      { $unwind: '$collectionIds' },
      { $group: { _id: '$collectionIds', count: { $sum: 1 } } },
    ]),
  ]);
  const byId = new Map(counts.map((row) => [row._id.toString(), row.count]));
  return items.map((item) => toDto(item, byId.get(item.id as string) ?? 0));
}

export async function createCollection(userId: string, input: CollectionInput): Promise<CollectionDto> {
  return toDto(await Collection.create({ userId, ...input }), 0);
}

export async function getCollection(userId: string, id: string): Promise<CollectionDetailDto> {
  const collection = await getOwnedCollection(userId, id);
  const match = {
    $match: { userId: new Types.ObjectId(userId), collectionIds: collection._id, deletedAt: null },
  };
  const [byType, topTags, latest] = await Promise.all([
    Memory.aggregate<{ _id: MemoryType; count: number }>([
      match,
      { $group: { _id: '$type', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    Memory.aggregate<{ _id: string; count: number }>([
      match,
      { $unwind: '$tags' },
      { $group: { _id: '$tags', count: { $sum: 1 } } },
      { $sort: { count: -1, _id: 1 } },
      { $limit: 8 },
    ]),
    Memory.findOne({ userId, collectionIds: id, deletedAt: null })
      .sort({ createdAt: -1 })
      .select('createdAt'),
  ]);
  return {
    ...toDto(
      collection,
      byType.reduce((sum, row) => sum + row.count, 0),
    ),
    stats: {
      byType: byType.map((row) => ({ type: row._id, count: row.count })),
      topTags: topTags.map((row) => ({ tag: row._id, count: row.count })),
      lastAddedAt: latest?.createdAt.toISOString() ?? null,
    },
  };
}

export async function updateCollection(
  userId: string,
  id: string,
  input: Partial<CollectionInput>,
): Promise<CollectionDetailDto> {
  const collection = await getOwnedCollection(userId, id);
  collection.set(input);
  await collection.save();
  return getCollection(userId, id);
}

/** Memories are kept; they only leave the collection. */
export async function deleteCollection(userId: string, id: string): Promise<void> {
  await transaction(async (session) => {
    const result = await Collection.deleteOne({ _id: id, userId }, { session });
    if (!result.deletedCount) throw notFound('Collection');
    await Memory.updateMany(
      { userId, collectionIds: id },
      { $pull: { collectionIds: id } },
      { session, timestamps: false },
    );
    await Conversation.updateMany({ userId, collectionId: id }, { collectionId: null }, { session });
  });
}

export async function changeMembers(
  userId: string,
  id: string,
  memoryIds: string[],
  action: 'add' | 'remove',
): Promise<void> {
  const collection = await getOwnedCollection(userId, id);
  await Memory.updateMany(
    { userId, _id: { $in: memoryIds }, deletedAt: null },
    action === 'add'
      ? { $addToSet: { collectionIds: collection._id } }
      : { $pull: { collectionIds: collection._id } },
    { timestamps: false },
  );
  collection.set('updatedAt', new Date());
  await collection.save();
}

export async function listTags(userId: string): Promise<TagDto[]> {
  const [tags, counts] = await Promise.all([
    Tag.find({ userId }).sort({ name: 1 }),
    Memory.aggregate<{ _id: string; count: number }>([
      { $match: { userId: new Types.ObjectId(userId), deletedAt: null } },
      { $unwind: '$tags' },
      { $group: { _id: '$tags', count: { $sum: 1 } } },
    ]),
  ]);
  const byName = new Map(counts.map((row) => [row._id, row.count]));
  return tags.map((tag) => ({ id: tag.id as string, name: tag.name, count: byName.get(tag.name) ?? 0 }));
}

/** Renaming to a tag that already exists merges the two. */
export async function renameTag(userId: string, id: string, name: string): Promise<void> {
  await transaction(async (session) => {
    const tag = await Tag.findOne({ _id: id, userId }, null, { session });
    if (!tag) throw notFound('Tag');
    if (tag.name === name) return;
    await replaceTag(userId, tag.name, name, session);
    if (await Tag.exists({ userId, name }).session(session))
      await Tag.deleteOne({ _id: id, userId }, { session });
    else await Tag.updateOne({ _id: id, userId }, { name }, { session });
  });
}
export async function deleteTag(userId: string, id: string): Promise<void> {
  await transaction(async (session) => {
    const tag = await Tag.findOneAndDelete({ _id: id, userId }, { session });
    if (!tag) throw notFound('Tag');
    await replaceTag(userId, tag.name, null, session);
  });
}
async function replaceTag(
  userId: string,
  from: string,
  to: string | null,
  session: import('mongoose').ClientSession,
) {
  const filter = { userId, tags: from };
  // MongoDB cannot add and remove on the same array in one update, so this takes two steps.
  if (to) {
    await Memory.updateMany(filter, { $addToSet: { tags: to } }, { session, timestamps: false });
    await DocumentChunk.updateMany(filter, { $addToSet: { tags: to } }, { session });
  }
  await Memory.updateMany(filter, { $pull: { tags: from } }, { session, timestamps: false });
  await DocumentChunk.updateMany(filter, { $pull: { tags: from } }, { session });
}
