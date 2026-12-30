// Runs in CI against real Redis and a real Atlas Search server. See .github/workflows/ci.yml.
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { setAi } from '../../src/ai/provider.js';
import { ensureSearchIndexes } from '../../src/ai/search/atlas.js';
import { createApp } from '../../src/app.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/database.js';
import { env } from '../../src/config/env.js';
import { closeRedis } from '../../src/config/redis.js';
import { handlers } from '../../src/jobs/handlers.js';
import { startWorkers } from '../../src/jobs/queue.js';
import { FakeAi } from '../fake-ai.js';

const app = createApp();
let stop: () => Promise<void>;

beforeAll(async () => {
  const uri = new URL(env.MONGODB_URI);
  uri.pathname = `/integration-${randomUUID().slice(0, 8)}`;
  await connectDatabase(uri.href);
  await ensureSearchIndexes();
  setAi(new FakeAi());
  stop = await startWorkers(handlers);
});
afterAll(async () => {
  await stop();
  await mongoose.connection.dropDatabase();
  await closeRedis();
  await disconnectDatabase();
});

async function newUser() {
  const { body } = await request(app)
    .post('/api/v1/auth/register')
    .send({ name: 'Test', email: `${randomUUID()}@example.com`, password: 'correct horse battery' })
    .expect(201);
  const token = body.data.accessToken as string;
  const send = (method: 'get' | 'post' | 'put', path: string) => {
    const agent = request(app);
    return agent[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
  };
  await send('put', '/users/me/ai-consent').send({ granted: true }).expect(200);
  return send;
}

it('processes through BullMQ and searches with Atlas, for the owner only', async () => {
  const [owner, other] = [await newUser(), await newUser()];
  const note = await owner('post', '/memories')
    .send({
      type: 'note',
      title: 'Consensus',
      content: 'Distributed ledger attacks and protection',
      category: 'Research',
    })
    .expect(201);
  const id = note.body.data.id as string;
  await vi.waitFor(
    async () => {
      const { body } = await owner('get', `/memories/${id}`);
      expect(body.data).toMatchObject({ status: 'completed', semanticReady: true });
    },
    { timeout: 30_000, interval: 300 },
  );

  const search = async (user: typeof owner, query: string) => {
    const { body } = await user('get', `/search?${query}`).expect(200);
    return (body.data.hits as { memory: { id: string } }[]).map((hit) => hit.memory.id);
  };
  // Atlas indexes a new document a moment after it is written.
  await vi.waitFor(
    async () => {
      expect(await search(owner, 'q=ledger&mode=keyword')).toEqual([id]);
      expect(await search(owner, 'q=blockchain+security&mode=semantic')).toEqual([id]);
    },
    { timeout: 60_000, interval: 1000 },
  );
  expect(
    await search(owner, 'q=ledger&mode=hybrid&category=Research&type=note&from=2020-01-01T00:00:00.000Z'),
  ).toEqual([id]);
  expect(await search(owner, 'q=ledger&mode=hybrid&category=Other')).toEqual([]);
  for (const mode of ['keyword', 'semantic', 'hybrid'])
    expect(await search(other, `q=ledger&mode=${mode}`)).toEqual([]);
});
