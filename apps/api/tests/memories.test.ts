import { describe, expect, it } from 'vitest';
import type { MemoryListItemDto } from '@memora/shared';
import { DocumentChunk, Memory, MemoryVersion } from '../src/modules/memories/memory.model.js';
import { createUser, inlineIdle, useServer, type TestUser } from './helpers.js';

useServer();
const titles = async (user: TestUser, query: string) =>
  ((await user.get(`/memories?${query}`)).body.data as MemoryListItemDto[]).map((item) => item.title);

describe('memory CRUD', () => {
  it('creates, processes, reads and edits a note', async () => {
    const user = await createUser();
    const created = await user.note('Hooks', '# React\n\nUse memo carefully.', {
      tags: ['React', 'react', ' UI '],
      category: 'Web',
    });
    const read = await user.read(created.id);
    expect(read).toMatchObject({
      status: 'completed',
      tags: ['react', 'ui'],
      category: 'Web',
      semanticReady: true,
    });
    const edited = await user.patch(`/memories/${created.id}`, {
      title: 'React hooks',
      content: 'Rewritten text',
    });
    expect(edited.status).toBe(200);
    await inlineIdle();
    const chunks = await DocumentChunk.find({ userId: user.id, memoryId: created.id, kind: 'chunk' });
    expect(chunks.map((chunk) => [chunk.text, chunk.title])).toEqual([['Rewritten text', 'React hooks']]);
  });
  it('validates input', async () => {
    const user = await createUser();
    const post = async (body: object) => (await user.post('/memories', body)).status;
    expect(await post({ type: 'note', title: '', content: 'x' })).toBe(422);
    expect(await post({ type: 'note', title: 'x', content: '' })).toBe(422);
    expect(await post({ type: 'pdf', title: 'x', content: 'x' })).toBe(422);
    expect(
      await post({
        type: 'note',
        title: 'x',
        content: 'x',
        tags: Array.from({ length: 21 }, (_, i) => `t${i}`),
      }),
    ).toBe(422);
    expect((await user.get('/memories/not-an-id')).status).toBe(422);
    expect((await user.get(`/memories/${'a'.repeat(24)}`)).status).toBe(404);
    expect((await user.post('/memories').set('Content-Type', 'application/json').send('{bad')).status).toBe(
      400,
    );
  });
  it('filters and sorts', async () => {
    const user = await createUser();
    await user.note('banana', 'x', { tags: ['fruit'], category: 'Food' });
    await user.note('Apple', 'x', { tags: ['fruit'] });
    const cherry = await user.note('cherry', 'x');
    await user.put(`/memories/${cherry.id}/favorite`, { value: true });
    expect(await titles(user, 'sort=title')).toEqual(['Apple', 'banana', 'cherry']);
    expect(await titles(user, 'sort=recent')).toEqual(['cherry', 'Apple', 'banana']);
    expect(await titles(user, 'tag=fruit&category=Food')).toEqual(['banana']);
    expect(await titles(user, 'favorite=true')).toEqual(['cherry']);
    expect(
      await titles(user, `from=${encodeURIComponent(new Date(Date.now() + 60_000).toISOString())}`),
    ).toEqual([]);
    await user.put(`/memories/${cherry.id}/archive`, { value: true });
    expect(await titles(user, 'sort=title')).toEqual(['Apple', 'banana']);
    expect(await titles(user, 'archived=true')).toEqual(['cherry']);
  });
  it('pages without gaps or repeats in every sort order, even with equal values', async () => {
    const user = await createUser();
    const now = new Date();
    await Memory.insertMany(
      Array.from({ length: 25 }, (_, i) => ({
        userId: user.id,
        type: 'note',
        title: i % 2 ? 'same' : 'Same',
        createdAt: now,
        updatedAt: now,
      })),
    );
    for (const sort of ['recent', 'updated', 'title']) {
      const seen: string[] = [];
      let cursor: string | null = '';
      do {
        const res = await user.get(`/memories?sort=${sort}&limit=7${cursor ? `&cursor=${cursor}` : ''}`);
        seen.push(...(res.body.data as MemoryListItemDto[]).map((item) => item.id));
        cursor = res.body.meta.nextCursor as string | null;
      } while (cursor);
      expect(seen.length, sort).toBe(25);
      expect(new Set(seen).size, sort).toBe(25);
    }
    expect((await user.get('/memories?cursor=broken')).status).toBe(400);
  });
});

describe('trash', () => {
  it('hides, restores and permanently deletes', async () => {
    const user = await createUser();
    const note = await user.note('Temporary', 'zebra facts');
    await user.delete(`/memories/${note.id}`).expect(204);
    expect((await user.get(`/memories/${note.id}`)).status).toBe(404);
    expect((await user.get('/search?q=zebra')).body.data.hits).toEqual([]);
    expect((await user.get('/memories/trash')).body.data).toHaveLength(1);
    await user.post(`/memories/${note.id}/restore`).expect(200);
    expect((await user.get('/search?q=zebra')).body.data.hits).toHaveLength(1);
    expect((await user.delete(`/memories/${note.id}/permanent`)).status).toBe(404);
    await user.delete(`/memories/${note.id}`);
    await user.delete(`/memories/${note.id}/permanent`).expect(204);
    await inlineIdle();
    expect(await Memory.countDocuments({ userId: user.id })).toBe(0);
    expect(await DocumentChunk.countDocuments({ userId: user.id })).toBe(0);
  });
  it('purges memories after 30 days', async () => {
    const { handlers } = await import('../src/jobs/handlers.js');
    const user = await createUser();
    const old = await user.note('Old', 'x');
    const fresh = await user.note('Fresh', 'y');
    await Memory.updateOne(
      { _id: old.id, userId: user.id },
      { deletedAt: new Date(Date.now() - 31 * 86_400_000) },
    );
    await user.delete(`/memories/${fresh.id}`);
    await handlers.sweep({}, { isLast: true });
    await inlineIdle();
    expect((await Memory.find({ userId: user.id })).map((item) => item.title)).toEqual(['Fresh']);
  });
});

describe('versions', () => {
  it('keeps earlier versions and restores them', async () => {
    const user = await createUser();
    const note = await user.note('Draft', 'first');
    await user.patch(`/memories/${note.id}`, { content: 'second' });
    await user.patch(`/memories/${note.id}`, { category: 'Only metadata' });
    const versions = (await user.get(`/memories/${note.id}/versions`)).body.data;
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ version: 1, content: 'first' });
    const restored = await user.post(`/memories/${note.id}/versions/1/restore`);
    expect(restored.body.data.content).toBe('first');
    expect((await user.get(`/memories/${note.id}/versions`)).body.data).toHaveLength(2);
  });
  it('keeps at most 20', async () => {
    const user = await createUser({ consent: false });
    const note = await user.note('Draft', 'v0');
    for (let i = 1; i <= 23; i++) await user.patch(`/memories/${note.id}`, { content: `v${i}` }).expect(200);
    expect(await MemoryVersion.countDocuments({ userId: user.id })).toBe(20);
  });
});

describe('collections and tags', () => {
  it('manages members and statistics, and keeps memories when deleted', async () => {
    const user = await createUser();
    const note = await user.note('One', 'x', { tags: ['a'] });
    const collection = (await user.post('/collections', { name: 'University' })).body.data;
    expect((await user.post('/collections', { name: 'university' })).status).toBe(409);
    await user.post(`/collections/${collection.id}/memories`, { memoryIds: [note.id] }).expect(204);
    const detail = (await user.get(`/collections/${collection.id}`)).body.data;
    expect(detail).toMatchObject({
      memoryCount: 1,
      stats: { byType: [{ type: 'note', count: 1 }], topTags: [{ tag: 'a', count: 1 }] },
    });
    expect(await titles(user, `collectionId=${collection.id}`)).toEqual(['One']);
    expect((await user.patch(`/collections/${collection.id}`, { name: 'Uni' })).body.data.name).toBe('Uni');
    await user.delete(`/collections/${collection.id}`).expect(204);
    expect((await user.read(note.id)).collectionIds).toEqual([]);
  });
  it('renames, merges and deletes tags', async () => {
    const user = await createUser();
    const note = await user.note('One', 'x', { tags: ['js', 'javascript'] });
    const tags = (await user.get('/tags')).body.data as { id: string; name: string }[];
    await user
      .patch(`/tags/${tags.find((tag) => tag.name === 'js')!.id}`, { name: 'javascript' })
      .expect(204);
    expect((await user.read(note.id)).tags).toEqual(['javascript']);
    expect((await user.get('/tags')).body.data).toMatchObject([{ name: 'javascript', count: 1 }]);
    await user.delete(`/tags/${tags.find((tag) => tag.name === 'javascript')!.id}`).expect(204);
    expect((await user.read(note.id)).tags).toEqual([]);
  });
});

describe('sharing and export', () => {
  it('shares chosen fields until revoked, expired or deleted', async () => {
    const { api } = await import('./helpers.js');
    const user = await createUser();
    const note = await user.note('Shared note', 'public body', { category: 'Private category' });
    const share = (await user.post(`/memories/${note.id}/shares`, {})).body.data;
    const token = (share.url as string).split('/s/')[1]!;
    const open = () => api().get(`/api/v1/public/shares/${token}`);
    const res = await open();
    expect(res.body.data).toMatchObject({ title: 'Shared note', content: 'public body', fileUrl: null });
    expect(JSON.stringify(res.body)).not.toMatch(/Private category|userId|example\.com/);
    expect(res.headers['x-robots-tag']).toContain('noindex');
    expect(JSON.stringify((await user.get(`/memories/${note.id}/shares`)).body)).not.toContain(token);
    await user.delete(`/memories/${note.id}`);
    expect((await open()).status).toBe(404);
    await user.post(`/memories/${note.id}/restore`);
    expect((await open()).status).toBe(200);
    await user.delete(`/shares/${share.id}`).expect(204);
    expect((await open()).status).toBe(404);
    const { SharedMemory } = await import('../src/modules/sharing/share.model.js');
    const second = (await user.post(`/memories/${note.id}/shares`, { expiresInDays: 1 })).body.data;
    await SharedMemory.updateOne(
      { _id: second.id, userId: user.id },
      { expiresAt: new Date(Date.now() - 1000) },
    );
    expect((await api().get(`/api/v1/public/shares/${second.url.split('/s/')[1]}`)).status).toBe(404);
  });
  it('exports valid JSON and Markdown', async () => {
    const user = await createUser({ consent: false });
    expect(JSON.parse((await user.get('/memories/export?format=json').buffer()).text)).toEqual([]);
    await user.note('A "quoted" title', 'one');
    await user.note('Second', 'two');
    const json = JSON.parse((await user.get('/memories/export?format=json').buffer()).text) as {
      title: string;
    }[];
    expect(json.map((item) => item.title)).toEqual(['A "quoted" title', 'Second']);
    const markdown = await user
      .get('/memories/export?format=markdown')
      .buffer()
      .parse((r, done) => {
        let text = '';
        r.on('data', (part: Buffer) => (text += part.toString()));
        r.on('end', () => done(null, text));
      });
    expect(markdown.body).toContain('# Second');
  });
});

describe('overview', () => {
  it('reports real numbers', async () => {
    const user = await createUser();
    const note = await user.note('One', 'x', { category: 'Work', tags: ['a'] });
    await user.read(note.id);
    await user.read(note.id);
    const dashboard = (await user.get('/dashboard')).body.data;
    expect(dashboard).toMatchObject({
      totals: { memories: 1, thisWeek: 1 },
      categories: [{ name: 'Work', count: 1 }],
    });
    expect(dashboard.frequent).toHaveLength(1);
    expect(dashboard.daily).toHaveLength(14);
    expect(dashboard.daily[13].count).toBe(1);
    expect((await user.get('/activity')).body.data[0]).toMatchObject({ kind: 'memory_added', title: 'One' });
    const usage = (await user.get('/usage')).body.data;
    expect(usage.today.tokens).toBeGreaterThan(0);
    expect(usage.storage).toMatchObject({ files: 0, textChars: 1, chunks: 1 });
  });
});
