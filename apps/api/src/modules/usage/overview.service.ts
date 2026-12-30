import { Types } from 'mongoose';
import type { ActivityDto, DashboardDto, UsageDto } from '@memora/shared';
import { env } from '../../config/env.js';
import { dayKey } from '../../utils/text.js';
import { Collection } from '../collections/collection.model.js';
import { Conversation } from '../conversations/conversation.model.js';
import { Insight } from '../insights/insight.model.js';
import { toInsightDto } from '../insights/insight.service.js';
import { LIST_FIELDS, toListItem } from '../memories/memory.dto.js';
import { DocumentChunk, Memory, StoredDocument } from '../memories/memory.model.js';
import { UsageRecord, tokensToday } from './usage.model.js';

const DAY = 86_400_000;
const lastDays = (count: number) =>
  Array.from({ length: count }, (_, index) => dayKey(new Date(Date.now() - (count - 1 - index) * DAY)));

export async function getDashboard(userId: string): Promise<DashboardDto> {
  const owner = new Types.ObjectId(userId);
  const live = { userId, deletedAt: null };
  const active = { ...live, archivedAt: null };
  const days = lastDays(14);
  const [
    memories,
    thisWeek,
    favorites,
    collections,
    recent,
    documents,
    frequent,
    categories,
    daily,
    insight,
  ] = await Promise.all([
    Memory.countDocuments(live),
    Memory.countDocuments({ ...live, createdAt: { $gte: new Date(Date.now() - 7 * DAY) } }),
    Memory.countDocuments({ ...live, isFavorite: true }),
    Collection.countDocuments({ userId }),
    Memory.find(active).sort({ createdAt: -1 }).limit(6).select(LIST_FIELDS),
    Memory.find({ ...active, type: { $in: ['pdf', 'docx', 'image'] } })
      .sort({ createdAt: -1 })
      .limit(5)
      .select(LIST_FIELDS),
    Memory.find({ ...active, viewCount: { $gt: 1 } })
      .sort({ viewCount: -1, lastViewedAt: -1 })
      .limit(5)
      .select(LIST_FIELDS),
    Memory.aggregate<{ _id: string; count: number }>([
      { $match: { userId: owner, deletedAt: null, category: { $ne: '' } } },
      { $group: { _id: '$category', count: { $sum: 1 } } },
      { $sort: { count: -1, _id: 1 } },
      { $limit: 6 },
    ]),
    Memory.aggregate<{ _id: string; count: number }>([
      { $match: { userId: owner, deletedAt: null, createdAt: { $gte: new Date(`${days[0]}T00:00:00Z`) } } },
      { $group: { _id: { $dateToString: { date: '$createdAt', format: '%Y-%m-%d' } }, count: { $sum: 1 } } },
    ]),
    Insight.findOne({ userId }).sort({ periodStart: -1 }),
  ]);
  const byDay = new Map(daily.map((row) => [row._id, row.count]));
  return {
    totals: { memories, thisWeek, favorites, collections },
    recent: recent.map(toListItem),
    documents: documents.map(toListItem),
    frequent: frequent.map(toListItem),
    categories: categories.map((row) => ({ name: row._id, count: row.count })),
    daily: days.map((day) => ({ day, count: byDay.get(day) ?? 0 })),
    latestInsight: insight ? toInsightDto(insight) : null,
  };
}

export async function getActivity(userId: string): Promise<ActivityDto[]> {
  const live = { userId, deletedAt: null };
  const [added, edited, conversations] = await Promise.all([
    Memory.find(live).sort({ createdAt: -1 }).limit(40).select('title createdAt'),
    Memory.find({ ...live, contentEditedAt: { $ne: null } })
      .sort({ contentEditedAt: -1 })
      .limit(40)
      .select('title contentEditedAt'),
    Conversation.find({ userId }).sort({ lastMessageAt: -1 }).limit(20),
  ]);
  const activity: ActivityDto[] = [
    ...added.map((item) => ({
      id: `added-${item.id as string}`,
      kind: 'memory_added' as const,
      title: item.title,
      link: `/app/memories/${item.id as string}`,
      at: item.createdAt.toISOString(),
    })),
    ...edited.map((item) => ({
      id: `edited-${item.id as string}`,
      kind: 'memory_edited' as const,
      title: item.title,
      link: `/app/memories/${item.id as string}`,
      at: item.contentEditedAt!.toISOString(),
    })),
    ...conversations.map((item) => ({
      id: `chat-${item.id as string}`,
      kind: 'conversation' as const,
      title: item.title,
      link: `/app/assistant/${item.id as string}`,
      at: item.lastMessageAt.toISOString(),
    })),
  ];
  return activity.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
}

export async function getUsage(userId: string): Promise<UsageDto> {
  const owner = new Types.ObjectId(userId);
  const days = lastDays(30);
  const [files, text, chunks, today, rows] = await Promise.all([
    StoredDocument.aggregate<{ files: number; bytes: number }>([
      { $match: { userId: owner } },
      { $group: { _id: null, files: { $sum: 1 }, bytes: { $sum: '$sizeBytes' } } },
    ]),
    Memory.aggregate<{ chars: number }>([
      { $match: { userId: owner, deletedAt: null } },
      { $group: { _id: null, chars: { $sum: { $strLenCP: '$content' } } } },
    ]),
    DocumentChunk.countDocuments({ userId, kind: 'chunk' }),
    tokensToday(userId),
    UsageRecord.find({ userId, day: { $gte: days[0] } }).lean(),
  ]);
  const daily = new Map(days.map((day) => [day, { day, inputTokens: 0, outputTokens: 0 }]));
  const operations = new Map<string, { operation: string; tokens: number; requests: number }>();
  for (const row of rows) {
    const day = daily.get(row.day);
    if (day) {
      day.inputTokens += row.inputTokens;
      day.outputTokens += row.outputTokens;
    }
    const total = operations.get(row.operation) ?? { operation: row.operation, tokens: 0, requests: 0 };
    total.tokens += row.inputTokens + row.outputTokens;
    total.requests += row.requests;
    operations.set(row.operation, total);
  }
  return {
    storage: {
      files: files[0]?.files ?? 0,
      fileBytes: files[0]?.bytes ?? 0,
      textChars: text[0]?.chars ?? 0,
      chunks,
    },
    today: { tokens: today, limit: env.AI_DAILY_TOKEN_LIMIT },
    daily: [...daily.values()],
    byOperation: [...operations.values()].sort((a, b) => b.tokens - a.tokens),
  };
}
