import { Types } from 'mongoose';
import type { SearchHitDto, SearchInput, SearchResultDto, SuggestionDto } from '@memora/shared';
import { aiForUser } from '../../ai/access.js';
import { fuseRankings, type RankedList } from '../../ai/search/fusion.js';
import { keepLiveHits, searchDriver, type ChunkHit } from '../../ai/search/index.js';
import { estimateTokens } from '../../ai/provider.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { escapeRegex, excerpt } from '../../utils/text.js';
import { Tag } from '../collections/collection.model.js';
import { LIST_FIELDS, toListItem } from '../memories/memory.dto.js';
import { Memory } from '../memories/memory.model.js';
import { assertWithinBudget, recordUsage } from '../usage/usage.model.js';

const SOURCE_LABEL = { vector: 'meaning', text: 'keyword', title: 'title' } as const;
type Source = keyof typeof SOURCE_LABEL;
interface Candidate {
  memoryId: string;
  hit: ChunkHit | null;
}

export async function search(userId: string, input: SearchInput): Promise<SearchResultDto> {
  const owner = new Types.ObjectId(userId);
  const filters = { type: input.type, category: input.category, from: input.from, to: input.to };
  const pool = input.limit * 4;
  let notice: string | null = null;
  let semanticUsed = false;

  const semantic = async (): Promise<ChunkHit[]> => {
    if (input.mode === 'keyword') return [];
    const ai = await aiForUser(owner);
    if (!ai) {
      notice = 'Search by meaning needs AI processing, so these are keyword matches.';
      return [];
    }
    try {
      await assertWithinBudget(owner);
      const vector = await ai.embedQuery(input.q);
      await recordUsage(owner, 'embedding', env.AI_EMBEDDING_MODEL, estimateTokens(input.q));
      const hits = await searchDriver.vector({ userId: owner, vector, kind: 'chunk', filters, limit: pool });
      semanticUsed = true;
      return hits.filter((hit) => hit.score >= env.RAG_MIN_SIMILARITY);
    } catch (error) {
      // Search should still answer when the AI service is down.
      logger.warn({ err: error }, 'Semantic search unavailable, using keywords');
      notice = 'Search by meaning is unavailable right now, so these are keyword matches.';
      return [];
    }
  };
  const vectorHits = await semantic();
  const useKeywords = input.mode !== 'semantic' || !semanticUsed;
  const [textHits, titleHits] = useKeywords
    ? await Promise.all([
        searchDriver.text({ userId: owner, query: input.q, filters, limit: pool }),
        // Also finds memories without chunks, such as a file whose text could not be read.
        Memory.find({
          userId,
          deletedAt: null,
          title: { $regex: escapeRegex(input.q), $options: 'i' },
          ...(input.type ? { type: input.type } : {}),
          ...(input.category ? { category: input.category } : {}),
          ...(input.from || input.to
            ? {
                createdAt: {
                  ...(input.from ? { $gte: input.from } : {}),
                  ...(input.to ? { $lte: input.to } : {}),
                },
              }
            : {}),
        })
          .select('_id')
          .limit(20),
      ])
    : [[], []];

  const live = new Set(
    (await keepLiveHits(owner, [...vectorHits, ...textHits])).map((hit) => hit.chunkId.toString()),
  );
  const toCandidates = (hits: ChunkHit[]): Candidate[] =>
    hits
      .filter((hit) => live.has(hit.chunkId.toString()))
      .map((hit) => ({ memoryId: hit.memoryId.toString(), hit }));
  const lists: RankedList<Candidate>[] = [
    { source: 'vector', items: toCandidates(vectorHits) },
    { source: 'text', items: toCandidates(textHits) },
    { source: 'title', items: titleHits.map((memory) => ({ memoryId: memory.id as string, hit: null })) },
  ];
  const ranked = fuseRankings(lists, (candidate) => candidate.memoryId).slice(0, input.limit);
  const memories = await Memory.find({
    userId,
    deletedAt: null,
    _id: { $in: ranked.map(({ item }) => item.memoryId) },
  }).select(LIST_FIELDS);
  const byId = new Map(memories.map((memory) => [memory.id as string, memory]));

  const hits = ranked.flatMap(({ item, sources }): SearchHitDto[] => {
    const memory = byId.get(item.memoryId);
    if (!memory) return [];
    return [
      {
        memory: toListItem(memory),
        passage: item.hit
          ? { text: excerpt(item.hit.text, 320), page: item.hit.page, heading: item.hit.heading }
          : null,
        matchedBy: [...sources].map((source) => SOURCE_LABEL[source as Source]),
      },
    ];
  });
  return { mode: input.mode, semanticUsed, notice, hits };
}

export async function suggest(userId: string, q: string): Promise<SuggestionDto[]> {
  const pattern = { $regex: `(^|\\s)${escapeRegex(q)}`, $options: 'i' };
  const [memories, tags] = await Promise.all([
    Memory.find({ userId, deletedAt: null, title: pattern }).sort({ updatedAt: -1 }).limit(6).select('title'),
    Tag.find({ userId, name: { $regex: `^${escapeRegex(q.toLowerCase())}` } }).limit(4),
  ]);
  return [
    ...memories.map((memory) => ({ kind: 'memory' as const, label: memory.title, id: memory.id as string })),
    ...tags.map((tag) => ({ kind: 'tag' as const, label: tag.name, id: null })),
  ];
}
