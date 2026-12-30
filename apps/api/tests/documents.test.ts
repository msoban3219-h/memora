import { describe, expect, it } from 'vitest';
import { chunkSections } from '../src/ai/chunker.js';
import { parsePage } from '../src/ai/extraction/index.js';
import { assertFetchable, fetchPage, isPublicAddress } from '../src/ai/extraction/safeFetch.js';
import { handlers } from '../src/jobs/handlers.js';
import { assertSafeZip } from '../src/modules/files/upload.js';
import { DocumentChunk, Memory, ProcessingJob } from '../src/modules/memories/memory.model.js';
import { normaliseText } from '../src/utils/text.js';
import { PNG, makeDocx, makePdf } from './files.js';
import { ai, api, createUser, inlineIdle, useServer } from './helpers.js';

useServer();

describe('uploads', () => {
  it('reads a PDF page by page', async () => {
    const user = await createUser();
    const res = await user.upload(
      await makePdf(['Gradient descent basics on page one', 'Random forests on page two']),
      'Machine Learning.pdf',
    );
    expect(res.status).toBe(202);
    expect(res.body.data).toMatchObject({ status: 'uploaded', type: 'pdf', title: 'Machine Learning' });
    const memory = await user.read(res.body.data.id);
    expect(memory).toMatchObject({
      status: 'completed',
      semanticReady: true,
      file: { pageCount: 2, mimeType: 'application/pdf' },
      ai: { category: 'Web Development', tags: ['react', 'frontend'] },
    });
    const chunks = await DocumentChunk.find({ userId: user.id, kind: 'chunk' }).sort({ index: 1 });
    expect(chunks.map((chunk) => chunk.page)).toEqual([1, 2]);
    expect((await user.get('/notifications')).body.data).toMatchObject({
      unread: 1,
      items: [{ type: 'processing_completed' }],
    });
  });
  it('uses OCR only for pages without text', async () => {
    const user = await createUser();
    const res = await user.upload(await makePdf(['This page has a normal text layer', null]), 'mixed.pdf');
    const memory = await user.read(res.body.data.id);
    expect(ai.ocrCalls).toBe(1);
    expect(memory.content).toContain('Text read from the scanned page');
    expect((await DocumentChunk.find({ userId: user.id, kind: 'chunk', page: 2 }))[0]?.text).toContain('OCR');
  });
  it('reads DOCX headings', async () => {
    const user = await createUser();
    const res = await user.upload(
      await makeDocx([
        { heading: 'Consensus', text: 'Nodes agree on state.' },
        { heading: 'Attacks', text: 'A majority can rewrite history.' },
      ]),
      'notes.docx',
    );
    expect((await user.read(res.body.data.id)).status).toBe('completed');
    const chunks = await DocumentChunk.find({ userId: user.id, kind: 'chunk' }).sort({ index: 1 });
    expect(chunks.map((chunk) => chunk.heading)).toEqual(['Consensus', 'Attacks']);
  });
  it('reads images and text files with non-Latin names', async () => {
    const user = await createUser();
    const image = await user.upload(PNG, 'photo.png');
    expect((await user.read(image.body.data.id)).content).toContain('OCR');
    const text = await user.upload(Buffer.from('Merhaba dünya'), 'öğrenme notları.txt');
    expect(await user.read(text.body.data.id)).toMatchObject({
      type: 'text',
      title: 'öğrenme notları',
      content: 'Merhaba dünya',
    });
  });
  it('trusts the bytes, not the name', async () => {
    const user = await createUser();
    expect((await user.upload(Buffer.from('MZ\0\0binary'), 'invoice.pdf')).status).toBe(415);
    expect((await user.upload(Buffer.from('<svg onload="alert(1)"/>'), 'x.svg')).status).toBe(415);
    expect((await user.upload(Buffer.from('<script>'), 'x.html')).status).toBe(415);
    expect((await user.upload(await makePdf(['real pdf inside']), 'renamed.txt')).body.data.type).toBe('pdf');
    expect((await user.upload(Buffer.alloc(0), 'empty.txt')).status).toBe(422);
    expect((await user.upload(Buffer.alloc(21 * 1024 * 1024, 'a'), 'big.txt')).status).toBe(413);
    expect((await user.post('/memories/upload')).status).toBe(422);
  });
  it('gives signed links that cannot be altered', async () => {
    const user = await createUser();
    const res = await user.upload(Buffer.from('file body'), 'a.txt');
    const url = new URL((await user.get(`/memories/${res.body.data.id}/file`)).body.data.url);
    const file = await api().get(url.pathname);
    expect(file.text).toBe('file body');
    expect(file.headers['content-security-policy']).toContain('sandbox');
    const [payload, signature] = url.pathname.split('/').pop()!.split('.');
    const data = JSON.parse(Buffer.from(payload!, 'base64url').toString());
    const forge = (change: object) =>
      Buffer.from(JSON.stringify({ ...data, ...change })).toString('base64url');
    expect((await api().get(`/api/v1/files/${forge({ k: '../../package.json' })}.${signature}`)).status).toBe(
      404,
    );
    expect((await api().get(`/api/v1/files/${forge({ e: Date.now() * 2 })}.${signature}`)).status).toBe(404);
  });
});

describe('failures', () => {
  it('fails damaged files at once with a clear message, then allows a retry', async () => {
    const user = await createUser();
    const res = await user.upload(Buffer.from('%PDF-1.7\nbroken'), 'broken.pdf');
    const id = res.body.data.id as string;
    expect(await user.read(id)).toMatchObject({
      status: 'failed',
      processingError: 'This PDF is damaged or cannot be read',
    });
    expect((await ProcessingJob.find({ userId: user.id }))[0]).toMatchObject({
      state: 'failed',
      attempts: 1,
    });
    expect((await user.post(`/memories/${id}/retry`)).status).toBe(202);
    await inlineIdle();
    expect(await ProcessingJob.countDocuments({ userId: user.id })).toBe(2);
  });
  it('keeps a document searchable by keyword when embeddings fail, then recovers', async () => {
    const user = await createUser();
    ai.failEmbedding = new Error('quota');
    const note = await user.note('Kubernetes', 'Pods and services');
    const failed = await user.read(note.id);
    expect(failed).toMatchObject({ status: 'failed', semanticReady: false });
    expect(failed.processingError).not.toContain('quota');
    expect((await ProcessingJob.find({ userId: user.id }))[0]?.attempts).toBe(4);
    expect((await user.get('/search?q=pods')).body.data).toMatchObject({
      semanticUsed: false,
      hits: [{ matchedBy: ['keyword'] }],
    });
    ai.failEmbedding = null;
    await user.post(`/memories/${note.id}/retry`);
    await inlineIdle();
    expect(await user.read(note.id)).toMatchObject({ status: 'completed', semanticReady: true });
    expect((await user.post(`/memories/${note.id}/retry`)).status).toBe(409);
  });
  it('recovers a job whose queue message was lost', async () => {
    const user = await createUser();
    const [memory] = await Memory.create([
      { userId: user.id, type: 'note', title: 'Lost', content: 'message' },
    ]);
    const job = await ProcessingJob.create({ userId: user.id, memoryId: memory!._id, version: 1 });
    await ProcessingJob.collection.updateOne(
      { _id: job._id },
      { $set: { updatedAt: new Date(Date.now() - 600_000) } },
    );
    await handlers.sweep({}, { isLast: true });
    await inlineIdle();
    expect((await user.read(memory!.id)).status).toBe('completed');
  });
  it('ignores an outdated job after a newer edit', async () => {
    const user = await createUser();
    const note = await user.note('Race', 'old text');
    await Memory.updateOne({ _id: note.id, userId: user.id }, { $inc: { pendingVersion: 5 } });
    const stale = await ProcessingJob.create({ userId: user.id, memoryId: note.id, version: 2 });
    await handlers.ingest({ userId: user.id, jobId: stale.id }, { isLast: false });
    expect((await ProcessingJob.findOne({ _id: stale._id, userId: user.id }))?.state).toBe('superseded');
    expect(await DocumentChunk.distinct('version', { userId: user.id })).toEqual([1]);
  });
});

describe('AI consent', () => {
  it('sends nothing to AI without consent, then indexes when it is given and erases when withdrawn', async () => {
    const user = await createUser({ consent: false });
    ai.failEmbedding = new Error('must not be called');
    const note = await user.note('Private', 'giraffe research');
    expect(await user.read(note.id)).toMatchObject({ status: 'completed', semanticReady: false, ai: null });
    const scan = await user.upload(await makePdf([null]), 'scan.pdf');
    expect((await user.read(scan.body.data.id)).processingError).toContain('Turn on AI processing');
    expect(ai.ocrCalls).toBe(0);
    expect((await user.get('/search?q=giraffe')).body.data).toMatchObject({
      semanticUsed: false,
      hits: [{ memory: { title: 'Private' } }],
    });
    expect((await user.ask('giraffe?')).res.body.error.code).toBe('AI_CONSENT_REQUIRED');

    ai.failEmbedding = null;
    await user.put('/users/me/ai-consent', { granted: true });
    await inlineIdle();
    expect((await user.read(note.id)).semanticReady).toBe(true);
    expect((await user.read(scan.body.data.id)).status).toBe('completed');

    await user.put('/users/me/ai-consent', { granted: false });
    expect(await DocumentChunk.countDocuments({ userId: user.id, embedding: { $exists: true } })).toBe(0);
    expect(await user.read(note.id)).toMatchObject({ ai: null, semanticReady: false });
    expect((await user.get('/search?q=giraffe')).body.data.hits).toHaveLength(1);
  });
});

describe('web pages', () => {
  it('extracts the article and its metadata', () => {
    const body = `<p>${'React rendering can be optimised with memoisation and careful state placement. '.repeat(12)}</p>`;
    const page = parsePage(
      `<html><head><title>Fallback</title><meta property="og:title" content="React speed"><meta name="description" content="Tips"></head><body><nav>Menu</nav><article><h2>Memo</h2>${body}</article><script>evil()</script></body></html>`,
      'https://www.example.com/a',
    );
    expect(page).toMatchObject({ title: 'React speed', description: 'Tips', siteName: 'example.com' });
    expect(page.sections[0]?.text).toContain('memoisation');
    expect(JSON.stringify(page)).not.toContain('evil');
  });
  it('refuses hostile markup quickly instead of blocking the worker', () => {
    const start = performance.now();
    const nested = `${'<div>'.repeat(400_000)}text`;
    const wide = '<p>text</p>'.repeat(200_000);
    for (const html of [nested, wide]) {
      expect(() => parsePage(html, 'https://example.com/')).toThrow('too complex');
    }
    expect(performance.now() - start).toBeLessThan(2000);
  });
  it('blocks private and local addresses', async () => {
    for (const address of [
      '127.0.0.1',
      '10.0.0.1',
      '192.168.1.1',
      '172.16.0.1',
      '169.254.169.254',
      '0.0.0.0',
      '::1',
      'fd00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '100.64.0.1',
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
    expect(isPublicAddress('93.184.215.14')).toBe(true);
    for (const url of [
      'http://127.0.0.1/',
      'http://2130706433/',
      'http://0x7f.1/',
      'http://[::1]/',
      'http://[::ffff:7f00:1]/',
      'ftp://example.com/',
      'file:///etc/passwd',
      'http://user:pw@example.com/',
      'http://example.com:22/',
    ]) {
      expect(() => assertFetchable(url), url).toThrow();
    }
    // A public-looking name that resolves to this computer is stopped at the DNS step.
    await expect(fetchPage('http://localhost/')).rejects.toThrow(/not allowed/);
    const user = await createUser();
    expect(
      (await user.post('/memories', { type: 'url', sourceUrl: 'http://169.254.169.254/latest' })).status,
    ).toBe(422);
  });
});

describe('text handling', () => {
  it('never lets a chunk cross a page', async () => {
    const chunks = await chunkSections([
      { text: 'a '.repeat(3000), page: 1, heading: null },
      { text: 'b', page: 2, heading: null },
    ]);
    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks.every((chunk) => chunk.text.length <= 2000)).toBe(true);
    expect(chunks.filter((chunk) => chunk.page === 2)).toHaveLength(1);
  });
  it('cleans extracted text', () => {
    expect(normaliseText('data-\nbase  is\u0000 fast\r\n\r\n\r\n\r\nnext')).toBe('database is fast\n\nnext');
  });
  it('rejects zip bombs', () => {
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt32LE(0xf0000000, 24);
    expect(() => assertSafeZip(entry)).toThrow(/too large/);
  });
});
