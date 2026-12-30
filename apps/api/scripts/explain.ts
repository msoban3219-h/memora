// Fills a temporary database with generated rows, then reports query plans and response times.
// Run "npm run db" first. The temporary database is dropped at the end.
import { randomUUID } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { searchDriver } from '../src/ai/search/index.js';
import { toBsonVector } from '../src/ai/vectors.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { EMBEDDING_DIMENSIONS, env } from '../src/config/env.js';
import { DocumentChunk, Memory } from '../src/modules/memories/memory.model.js';
import { listMemoriesSchema } from '@memora/shared';
import { listMemories } from '../src/modules/memories/memory.service.js';
import { getDashboard } from '../src/modules/usage/overview.service.js';

const MINE = 5_000;
const OTHERS = 15_000;
const CHUNKS = 5_000;
const database = `memora-explain-${randomUUID().slice(0, 8)}`;
const uri = new URL(env.MONGODB_URI);
uri.pathname = `/${database}`;
await connectDatabase(uri.href);
try {
  const me = new Types.ObjectId();
  const others = Array.from({ length: 30 }, () => new Types.ObjectId());
  const words =
    'react index vector ledger garden travel invoice lecture recipe contract cluster budget'.split(' ');
  const pick = (i: number) => words[(i * 7) % words.length]!;
  const memories = Array.from({ length: MINE + OTHERS }, (_, i) => ({
    _id: new Types.ObjectId(),
    userId: i < MINE ? me : others[i % others.length]!,
    type: i % 3 ? 'note' : 'pdf',
    title: `${pick(i)} ${i}`,
    description: '',
    excerpt: '',
    content: `${pick(i)} ${pick(i + 1)} ${pick(i + 2)}`,
    category: pick(i),
    tags: [pick(i + 3)],
    collectionIds: [],
    isFavorite: i % 20 === 0,
    archivedAt: i % 10 === 0 ? new Date() : null,
    status: 'completed',
    deletedAt: null,
    purgeRequestedAt: null,
    contentVersion: 1,
    indexedVersion: 1,
    embeddedVersion: 1,
    viewCount: i % 50,
    createdAt: new Date(Date.now() - i * 60_000),
    updatedAt: new Date(Date.now() - i * 60_000),
  }));
  await Memory.collection.insertMany(memories);
  const randomVector = () => {
    const values = Array.from({ length: EMBEDDING_DIMENSIONS }, () => Math.random() - 0.5);
    const length = Math.hypot(...values);
    return values.map((value) => value / length);
  };
  for (let start = 0; start < CHUNKS; start += 1000) {
    await DocumentChunk.collection.insertMany(
      memories.slice(start, start + 1000).map((memory) => ({
        userId: me,
        memoryId: memory._id,
        version: 1,
        kind: 'chunk',
        index: 0,
        text: memory.content,
        title: memory.title,
        tags: memory.tags,
        category: memory.category,
        memoryType: memory.type,
        memoryCreatedAt: memory.createdAt,
        page: null,
        heading: null,
        embedding: toBsonVector(randomVector()),
      })),
    );
  }

  console.log(`\nPlans for ${MINE} of ${MINE + OTHERS} memories`);
  type Stats = {
    executionStats: { totalDocsExamined: number; totalKeysExamined: number; nReturned: number };
    queryPlanner: { winningPlan: unknown };
  };
  const base = { userId: me, deletedAt: null, purgeRequestedAt: null };
  for (const [name, filter, sort] of [
    ['newest', { ...base, archivedAt: null }, { createdAt: -1, _id: -1 }],
    ['by tag', { ...base, tags: 'react' }, { createdAt: -1, _id: -1 }],
    ['favorites', { ...base, isFavorite: true }, { createdAt: -1, _id: -1 }],
    ['by category', { ...base, category: 'react' }, { createdAt: -1, _id: -1 }],
  ] as const) {
    const plan = (await Memory.collection
      .find(filter)
      .sort(sort)
      .limit(25)
      .explain('executionStats')) as unknown as Stats;
    const text = JSON.stringify(plan.queryPlanner.winningPlan);
    console.log(
      `${name.padEnd(12)} ${/"indexName":"([^"]+)"/.exec(text)?.[1] ?? 'NO INDEX'}, read ${plan.executionStats.totalDocsExamined} for ${plan.executionStats.nReturned}${text.includes('"SORT"') ? ', sorts in memory' : ''}`,
    );
  }

  console.log('\nTimes (median and slowest of 15)');
  const time = async (name: string, work: () => Promise<unknown>) => {
    const runs: number[] = [];
    for (let i = 0; i < 15; i++) {
      const start = performance.now();
      await work();
      runs.push(performance.now() - start);
    }
    runs.sort((a, b) => a - b);
    console.log(
      `${name.padEnd(34)} ${runs[7]!.toFixed(0).padStart(5)} ms ${runs[14]!.toFixed(0).padStart(5)} ms`,
    );
  };
  const id = me.toString();
  const vector = randomVector();
  await time('Memory list', () => listMemories(id, listMemoriesSchema.parse({})));
  await time('Dashboard', () => getDashboard(id));
  await time(`Vector search, ${CHUNKS} passages`, () =>
    searchDriver.vector({ userId: me, vector, kind: 'chunk', filters: {}, limit: 30 }),
  );
  await time(`Keyword search, ${CHUNKS} passages`, () =>
    searchDriver.text({ userId: me, query: 'vector index', filters: {}, limit: 30 }),
  );
} finally {
  if (mongoose.connection.name === database) await mongoose.connection.dropDatabase();
  await disconnectDatabase();
}
