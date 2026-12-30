import { describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { documentedRoutes } from '../src/utils/route.js';
import { Memory } from '../src/modules/memories/memory.model.js';
import { ai, api, createUser, useServer } from './helpers.js';
import { makePdf } from './files.js';

useServer();

describe('tenant isolation', () => {
  it("answers 404 for every operation on another user's data", async () => {
    const [owner, intruder] = [await createUser(), await createUser()];
    const memory = (await owner.upload(await makePdf(['Owner secret text']), 'secret.pdf')).body.data;
    const collection = (await owner.post('/collections', { name: 'Private' })).body.data;
    const conversation = (await owner.ask('secret text?')).id;
    const share = (await owner.post(`/memories/${memory.id}/shares`, {})).body.data;
    const tag =
      (await owner.patch(`/memories/${memory.id}`, { tags: ['mine'] })) &&
      (await owner.get('/tags')).body.data[0];
    const session = (await owner.get('/users/me/sessions')).body.data[0];
    const notification = (await owner.get('/notifications')).body.data.items[0];
    const m = `/memories/${memory.id}`;
    const attempts = [
      intruder.get(m),
      intruder.patch(m, { title: 'x' }),
      intruder.delete(m),
      intruder.post(`${m}/restore`),
      intruder.delete(`${m}/permanent`),
      intruder.put(`${m}/favorite`, { value: true }),
      intruder.put(`${m}/archive`, { value: true }),
      intruder.get(`${m}/status`),
      intruder.post(`${m}/retry`),
      intruder.get(`${m}/file`),
      intruder.get(`${m}/related`),
      intruder.post(`${m}/suggestions`),
      intruder.post(`${m}/suggestions/apply`, { category: 'x' }),
      intruder.get(`${m}/versions`),
      intruder.post(`${m}/versions/1/restore`),
      intruder.get(`${m}/shares`),
      intruder.post(`${m}/shares`, {}),
      intruder.get(`/collections/${collection.id}`),
      intruder.patch(`/collections/${collection.id}`, { name: 'x' }),
      intruder.delete(`/collections/${collection.id}`),
      intruder.post(`/collections/${collection.id}/memories`, { memoryIds: [memory.id] }),
      intruder.get(`/conversations/${conversation}`),
      intruder.get(`/conversations/${conversation}/messages`),
      intruder.post(`/conversations/${conversation}/messages`, { question: 'secret?' }),
      intruder.delete(`/conversations/${conversation}`),
      intruder.patch(`/conversations/${conversation}`, { title: 'x' }),
      intruder.delete(`/shares/${share.id}`),
      intruder.delete(`/tags/${tag.id}`),
      intruder.patch(`/tags/${tag.id}`, { name: 'x' }),
      intruder.delete(`/users/me/sessions/${session.id}`),
      intruder.patch(`/notifications/${notification.id}/read`),
    ];
    const results = await Promise.all(attempts);
    expect(
      results
        .map((res) => `${res.request.method} ${res.request.url.split('/v1')[1]} ${res.status}`)
        .filter((line) => !line.endsWith('404')),
    ).toEqual([]);
    expect((await owner.read(memory.id)).title).toBe('secret');
  });

  it("never finds, lists or cites another user's memories", async () => {
    const [owner, intruder] = [await createUser(), await createUser()];
    const memory = await owner.note('Salary negotiation', 'My salary target is ninety thousand', {
      tags: ['salary'],
    });
    for (const mode of ['hybrid', 'keyword', 'semantic']) {
      expect((await intruder.get(`/search?q=salary+target&mode=${mode}`)).body.data.hits, mode).toEqual([]);
      expect((await owner.get(`/search?q=salary+target&mode=${mode}`)).body.data.hits, mode).toHaveLength(1);
    }
    expect((await intruder.get('/search/suggestions?q=sal')).body.data).toEqual([]);
    // The owner's own memory was already sent for the owner's suggestions, so look only at what follows.
    ai.prompts = [];
    const answer = await intruder.ask('What is my salary target?');
    expect(answer.message).toMatchObject({ grounded: false, citations: [] });
    expect(ai.prompts.join()).not.toContain('ninety thousand');
    expect((await intruder.post('/conversations', { memoryIds: [memory.id] })).status).toBe(422);
    const mine = await intruder.note('Mine', 'x');
    const collection = (await owner.post('/collections', { name: 'C' })).body.data;
    expect((await intruder.patch(`/memories/${mine.id}`, { collectionIds: [collection.id] })).status).toBe(
      422,
    );
    for (const path of [
      '/memories',
      '/dashboard',
      '/activity',
      '/insights',
      '/memories/duplicates',
      '/memories/export?format=json',
    ]) {
      expect((await intruder.get(path).buffer()).text, path).not.toContain('Salary');
    }
  });

  it('stops queries that forget the tenant', async () => {
    await expect(Memory.find({ title: 'x' })).rejects.toThrow('Tenant guard');
    await expect(Memory.find({ userId: undefined })).rejects.toThrow('Tenant guard');
    await expect(Memory.updateMany({}, { title: 'x' })).rejects.toThrow('Tenant guard');
    await expect(Memory.deleteMany({})).rejects.toThrow('Tenant guard');
    await expect(Memory.findById('a'.repeat(24))).rejects.toThrow('Tenant guard');
    await expect(Memory.aggregate([{ $match: { title: 'x' } }])).rejects.toThrow('Tenant guard');
    expect(await Memory.find({ userId: new mongoose.Types.ObjectId() })).toEqual([]);
  });

  it('requires sign-in on every route that is not explicitly public', async () => {
    const open = documentedRoutes
      .filter(({ config }) => config.auth === false)
      .map(({ fullPath }) => fullPath);
    expect(open.sort()).toEqual([
      '/auth/forgot-password',
      '/auth/google',
      '/auth/google/callback',
      '/auth/login',
      '/auth/logout',
      '/auth/refresh',
      '/auth/register',
      '/auth/reset-password',
      '/auth/two-factor',
      '/config',
      '/files/:token',
      '/public/shares/:token',
    ]);
    for (const { fullPath, config } of documentedRoutes.filter(({ config }) => config.auth !== false)) {
      const path = `/api/v1${fullPath}`.replace(/:version/, '1').replace(/:\w+/g, 'a'.repeat(24));
      expect((await api()[config.method](path)).status, `${config.method} ${path}`).toBe(401);
    }
  });
});
