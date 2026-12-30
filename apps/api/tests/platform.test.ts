import { describe, expect, it } from 'vitest';
import { api, createUser, useServer } from './helpers.js';
import { PNG } from './files.js';

useServer();

describe('platform', () => {
  it('reports health', async () => {
    expect((await api().get('/api/health/live')).status).toBe(200);
    expect((await api().get('/api/health/ready')).body).toMatchObject({
      status: 'ok',
      checks: { mongodb: 'ok' },
    });
  });
  it('documents every route', async () => {
    const spec = (await api().get('/api/openapi.json')).body;
    expect(Object.keys(spec.paths).length).toBeGreaterThan(45);
    expect(spec.paths['/memories/{id}'].patch.requestBody).toBeTruthy();
    expect(spec.paths['/auth/login'].post.security).toEqual([]);
    expect((await api().get('/api/docs/')).status).toBe(200);
  });
  it('uses one error format and security headers', async () => {
    const res = await api().get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      success: false,
      error: { code: 'NOT_FOUND', requestId: expect.any(String) },
    });
    expect(res.headers).toMatchObject({ 'x-content-type-options': 'nosniff' });
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
  it('only allows the web app origin', async () => {
    const res = await api().get('/api/health/live').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).not.toBe('https://evil.example');
    const allowed = await api()
      .options('/api/v1/memories')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });
  it('handles profile, picture and preferences', async () => {
    const user = await createUser();
    expect((await user.patch('/users/me', { name: 'New Name' })).body.data.name).toBe('New Name');
    const put = (file: Buffer, name: string) =>
      api()
        .put('/api/v1/users/me/avatar')
        .set('Authorization', `Bearer ${user.token}`)
        .attach('avatar', file, name);
    const avatar = (await put(PNG, 'me.png')).body.data.avatarUrl as string;
    const image = await api().get(new URL(avatar).pathname);
    expect(image.headers['content-type']).toBe('image/png');
    expect((await put(Buffer.from('text'), 'me.txt')).status).toBe(415);
    expect((await user.delete('/users/me/avatar')).body.data.avatarUrl).toBeNull();
    expect(
      (await user.patch('/users/me/preferences', { theme: 'dark', aiModel: 'gemini-helium' })).body.data
        .preferences,
    ).toEqual({ theme: 'dark', aiModel: 'gemini-helium' });
    expect((await user.patch('/users/me/preferences', { aiModel: 'anything' })).status).toBe(422);
  });
});
