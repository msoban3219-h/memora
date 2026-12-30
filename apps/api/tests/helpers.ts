import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, inject } from 'vitest';
import type { AskEvent, MemoryDetailDto } from '@memora/shared';
import { setAi } from '../src/ai/provider.js';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { handlers } from '../src/jobs/handlers.js';
import { inlineIdle, startInlineRunner } from '../src/jobs/queue.js';
import { FakeAi } from './fake-ai.js';

export const app = createApp();
export const api = () => request(app);
export let ai: FakeAi;
export { inlineIdle };

export function useServer(): void {
  beforeAll(async () => {
    const uri = new URL(inject('mongoUri'));
    uri.pathname = `/t-${randomUUID().slice(0, 8)}`;
    await connectDatabase(uri.href);
    startInlineRunner(handlers);
  });
  beforeEach(() => {
    ai = new FakeAi();
    setAi(ai);
  });
  afterAll(async () => {
    await inlineIdle();
    await disconnectDatabase();
  });
}

export const PASSWORD = 'correct horse battery';

export class TestUser {
  constructor(
    readonly token: string,
    readonly id: string,
    readonly email: string,
    readonly cookie: string,
  ) {}
  private send(method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string) {
    return api()[method](`/api/v1${path}`).set('Authorization', `Bearer ${this.token}`);
  }
  get = (path: string) => this.send('get', path);
  post = (path: string, body?: object) => this.send('post', path).send(body ?? {});
  put = (path: string, body?: object) => this.send('put', path).send(body ?? {});
  patch = (path: string, body?: object) => this.send('patch', path).send(body ?? {});
  delete = (path: string, body?: object) => this.send('delete', path).send(body ?? {});

  async note(title: string, content: string, extra: object = {}): Promise<MemoryDetailDto> {
    const res = await this.post('/memories', { type: 'note', title, content, ...extra });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    await inlineIdle();
    return res.body.data as MemoryDetailDto;
  }
  async upload(file: Buffer, name: string, fields: Record<string, string> = {}) {
    const req = this.send('post', '/memories/upload').attach('file', file, name);
    for (const [key, value] of Object.entries(fields)) req.field(key, value);
    const res = await req;
    await inlineIdle();
    return res;
  }
  async read(id: string): Promise<MemoryDetailDto> {
    return (await this.get(`/memories/${id}`)).body.data as MemoryDetailDto;
  }
  async ask(question: string, conversationId?: string) {
    const id = conversationId ?? ((await this.post('/conversations')).body.data.id as string);
    const res = await this.post(`/conversations/${id}/messages`, { question });
    const events = res.text
      .split('\n\n')
      .filter((line) => line.startsWith('data: '))
      .map((line) => JSON.parse(line.slice(6)) as AskEvent);
    const done = events.find((event) => event.type === 'done');
    return { id, res, events, message: done?.type === 'done' ? done.message : undefined };
  }
}

export async function createUser(options: { consent?: boolean } = {}): Promise<TestUser> {
  const email = `${randomUUID()}@example.com`;
  const res = await api()
    .post('/api/v1/auth/register')
    .send({ name: 'Test User', email, password: PASSWORD });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const user = new TestUser(res.body.data.accessToken, res.body.data.user.id, email, sessionCookie(res));
  if (options.consent ?? true) {
    expect((await user.put('/users/me/ai-consent', { granted: true })).status).toBe(200);
    await inlineIdle();
  }
  return user;
}

export function sessionCookie(res: request.Response): string {
  const cookies = (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
  return cookies.find((cookie) => cookie.startsWith('memora_session='))?.split(';')[0] ?? '';
}
