import { Types } from 'mongoose';
import type {
  ApplySuggestionsInput,
  DuplicateGroupDto,
  MemoryDetailDto,
  RelatedDto,
  VersionDto,
} from '@memora/shared';
import { requireAi } from '../../ai/access.js';
import { keepLiveHits, searchDriver } from '../../ai/search/index.js';
import { cosine, fromBsonVector } from '../../ai/vectors.js';
import { suggestMetadata } from '../../jobs/ingest.js';
import { conflict } from '../../utils/errors.js';
import { DocumentChunk, Memory, MemoryVersion, type MemoryFields } from './memory.model.js';
import { getOwned, toDetail, updateMemory } from './memory.service.js';

const RELATED_MIN = 0.6;
const DUPLICATE_MIN = 0.96;
const DUPLICATE_SCAN = 600;

export async function relatedMemories(userId: string, id: string): Promise<RelatedDto[]> {
  const memory = await getOwned(userId, id);
  const summary = await DocumentChunk.findOne({
    userId,
    memoryId: id,
    kind: 'summary',
    version: memory.indexedVersion,
  })
    .select('+embedding')
    .lean();
  const vector = fromBsonVector(summary?.embedding);
  if (!vector) return [];
  const owner = new Types.ObjectId(userId);
  const hits = await searchDriver.vector({
    userId: owner,
    vector: [...vector],
    kind: 'summary',
    filters: {},
    limit: 12,
  });
  const close = (await keepLiveHits(owner, hits))
    .filter((hit) => !hit.memoryId.equals(memory._id) && hit.score >= RELATED_MIN)
    .slice(0, 5);
  const rows = await Memory.find({ userId, _id: { $in: close.map((hit) => hit.memoryId) } }).select(
    'title type excerpt',
  );
  const byId = new Map(rows.map((row) => [row.id as string, row]));
  return close.flatMap((hit) => {
    const row = byId.get(hit.memoryId.toString());
    return row
      ? [
          {
            id: row.id as string,
            title: row.title,
            type: row.type,
            excerpt: row.excerpt,
            similarity: Number(hit.score.toFixed(3)),
          },
        ]
      : [];
  });
}

export async function findDuplicates(userId: string): Promise<DuplicateGroupDto[]> {
  const owner = new Types.ObjectId(userId);
  const exact = await Memory.aggregate<{ ids: Types.ObjectId[] }>([
    { $match: { userId: owner, deletedAt: null, contentHash: { $ne: '' } } },
    { $sort: { createdAt: 1 } },
    { $group: { _id: '$contentHash', ids: { $push: '$_id' }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $limit: 50 },
  ]);
  const groups = exact.map(({ ids }) => ({ kind: 'exact' as const, similarity: 1, ids }));
  const known = new Set(exact.flatMap(({ ids }) => ids.map(String)));

  // Compares the most recent memories in pairs using their averaged vectors.
  const summaries = (
    await DocumentChunk.find({ userId, kind: 'summary' })
      .sort({ memoryCreatedAt: -1 })
      .limit(DUPLICATE_SCAN)
      .select('+embedding')
      .lean()
  ).flatMap((row) => {
    const vector = fromBsonVector(row.embedding);
    return vector ? [{ id: row.memoryId, vector }] : [];
  });
  const similar: { similarity: number; ids: Types.ObjectId[] }[] = [];
  for (let i = 0; i < summaries.length; i++) {
    for (let j = i + 1; j < summaries.length; j++) {
      const a = summaries[i]!;
      const b = summaries[j]!;
      if (known.has(a.id.toString()) && known.has(b.id.toString())) continue;
      const similarity = cosine(a.vector, b.vector);
      if (similarity >= DUPLICATE_MIN) similar.push({ similarity, ids: [a.id, b.id] });
    }
  }
  similar.sort((a, b) => b.similarity - a.similarity);
  const all = [...groups, ...similar.slice(0, 30).map((pair) => ({ kind: 'similar' as const, ...pair }))];

  type Row = Pick<MemoryFields, 'title' | 'type' | 'createdAt'> & { _id: Types.ObjectId };
  const rows = await Memory.find({ userId, deletedAt: null, _id: { $in: all.flatMap((group) => group.ids) } })
    .select('title type createdAt')
    .lean<Row[]>();
  const byId = new Map(rows.map((row) => [row._id.toString(), row]));
  return all
    .map((group) => ({
      kind: group.kind,
      similarity: Number(group.similarity.toFixed(3)),
      memories: group.ids.flatMap((id) => {
        const row = byId.get(id.toString());
        return row
          ? [{ id: id.toString(), title: row.title, type: row.type, createdAt: row.createdAt.toISOString() }]
          : [];
      }),
    }))
    .filter((group) => group.memories.length > 1);
}

export async function generateSuggestions(userId: string, id: string): Promise<MemoryDetailDto> {
  const memory = await getOwned(userId, id);
  if (!memory.content) throw conflict('There is no text to analyse yet', 'STILL_PROCESSING');
  const { ai } = await requireAi(userId);
  await suggestMetadata(memory._id, userId, ai);
  return toDetail(await getOwned(userId, id));
}

/** Copies chosen suggestions into the user's own fields. Nothing is applied without this step. */
export async function applySuggestions(
  userId: string,
  id: string,
  input: ApplySuggestionsInput,
): Promise<MemoryDetailDto> {
  const memory = await getOwned(userId, id);
  const summary = input.useSummaryAsDescription ? memory.ai?.summary : undefined;
  const changes = {
    ...(input.category !== undefined ? { category: input.category } : {}),
    ...(input.tags ? { tags: [...new Set([...memory.tags, ...input.tags])].slice(0, 20) } : {}),
    ...(summary ? { description: summary.slice(0, 1000) } : {}),
  };
  return Object.keys(changes).length ? updateMemory(userId, id, changes) : toDetail(memory);
}

export async function listVersions(userId: string, id: string): Promise<VersionDto[]> {
  await getOwned(userId, id);
  const versions = await MemoryVersion.find({ userId, memoryId: id }).sort({ version: -1 });
  return versions.map((item) => ({
    id: item.id as string,
    version: item.version,
    title: item.title,
    description: item.description,
    content: item.content,
    tags: [...item.tags],
    createdAt: item.createdAt.toISOString(),
  }));
}
