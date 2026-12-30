import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Options } from 'express-rate-limit';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.CRON_SECRET = 'test-cron-secret';
});
const { MongoRateLimitStore } = await import('../src/middleware/mongoStore.js');
const { DatabaseStorage } = await import('../src/modules/files/storage.js');
const { ProcessingJob, Memory } = await import('../src/modules/memories/memory.model.js');
const { handleRequest } = await import('../src/handler.js');
const { env } = await import('../src/config/env.js');
const { api, createUser, inlineIdle, useServer } = await import('./helpers.js');

useServer();

describe('files in the database', () => {
  it('stores, replaces, streams and deletes a file', async () => {
    const storage = new DatabaseStorage();
    const large = Buffer.alloc(700_000, 'a');
    await storage.put('u1/a.txt', Buffer.from('first'), 'text/plain');
    await storage.put('u1/a.txt', large, 'text/plain');
    expect((await storage.get('u1/a.txt')).equals(large)).toBe(true);
    expect(await mongoose.connection.collection('files.files').countDocuments()).toBe(1);
    await storage.delete('u1/a.txt');
    await storage.delete('u1/a.txt');
    await expect(storage.get('u1/a.txt')).rejects.toThrow();
    expect(await mongoose.connection.collection('files.chunks').countDocuments()).toBe(0);
  });
});

describe('rate limits in the database', () => {
  const create = (windowMs: number) => {
    const store = new MongoRateLimitStore('test');
    store.init({ windowMs } as Options);
    return store;
  };
  it('counts across copies of the API without losing any', async () => {
    const [one, two] = [create(60_000), create(60_000)];
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => (i % 2 ? one : two).increment('ada@example.com')),
    );
    expect(results.map((item) => item.totalHits).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
    expect(JSON.stringify(await mongoose.connection.collection('ratelimits').find().toArray())).not.toContain(
      'ada@',
    );
  });
  it('starts again when the window is over', async () => {
    const store = create(150);
    await store.increment('b');
    expect((await store.increment('b')).totalHits).toBe(2);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect((await store.increment('b')).totalHits).toBe(1);
  });
});

describe('daily run', () => {
  it('needs the secret', async () => {
    expect((await api().get('/api/cron')).status).toBe(401);
    expect((await api().get('/api/cron').set('Authorization', 'Bearer wrong')).status).toBe(401);
  });
  it('finishes work that a stopped process left behind', async () => {
    const user = await createUser({ consent: false });
    const note = await user.note('Left behind', 'half processed text');
    const past = new Date(Date.now() - 10 * 60_000);
    await Memory.updateOne({ _id: note.id, userId: user.id }, { status: 'processing' });
    await ProcessingJob.updateOne(
      { memoryId: note.id, userId: user.id },
      { state: 'running', updatedAt: past },
      { timestamps: false },
    );
    expect((await api().get('/api/cron').set('Authorization', 'Bearer test-cron-secret')).status).toBe(200);
    await inlineIdle();
    expect((await user.get(`/memories/${note.id}/status`)).body.data.status).toBe('completed');
  });
  it('gives up on a document that never finishes', async () => {
    const user = await createUser({ consent: false });
    const note = await user.note('Too large', 'text');
    await Memory.updateOne({ _id: note.id, userId: user.id }, { status: 'processing' });
    await ProcessingJob.updateOne(
      { memoryId: note.id, userId: user.id },
      { state: 'running', attempts: 8, updatedAt: new Date(Date.now() - 10 * 60_000) },
      { timestamps: false },
    );
    await api().get('/api/cron').set('Authorization', 'Bearer test-cron-secret');
    await inlineIdle();
    const { status, processingError } = (await user.get(`/memories/${note.id}/status`)).body.data;
    expect(status).toBe('failed');
    expect(processingError).toContain('took too long');
  });
});

describe('inside another server', () => {
  let server: Server;
  const background: Promise<unknown>[] = [];
  beforeAll(async () => {
    env.MONGODB_URI = 'unused';
    vi.spyOn(mongoose, 'connect').mockResolvedValue(mongoose);
    server = createServer((req, res) => void handleRequest(req, res, (work) => background.push(work)));
    await new Promise<void>((resolve) => server.listen(0, resolve));
  });
  afterAll(() => server.close());

  it('answers, and tells the host to wait for background work', async () => {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
    expect(await (await fetch(`${base}/health/live`)).json()).toEqual({ status: 'ok' });
    const user = await createUser({ consent: false });
    const before = background.length;
    const saved = await fetch(`${base}/v1/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
      body: JSON.stringify({ type: 'note', title: 'Hosted', content: 'Saved through Next.js' }),
    });
    expect(saved.status).toBe(201);
    expect(background.length).toBeGreaterThan(before);
    await Promise.all(background);
    const { data } = (await saved.json()) as { data: { id: string } };
    expect((await user.get(`/memories/${data.id}/status`)).body.data.status).toBe('completed');
  });
});
