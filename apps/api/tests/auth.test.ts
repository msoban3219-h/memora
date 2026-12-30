import { describe, expect, it } from 'vitest';
import { Session } from '../src/modules/auth/session.model.js';
import { User } from '../src/modules/users/user.model.js';
import { signInWithGoogle } from '../src/modules/auth/auth.service.js';
import { testOutbox } from '../src/utils/mailer.js';
import { PASSWORD, api, createUser, inlineIdle, sessionCookie, useServer } from './helpers.js';

useServer();
const refresh = (cookie: string) => api().post('/api/v1/auth/refresh').set('Cookie', cookie);

describe('registration and login', () => {
  it('stores a bcrypt hash and never returns it', async () => {
    const user = await createUser();
    const stored = await User.findById(user.id).select('+passwordHash');
    expect(stored?.passwordHash).toMatch(/^\$2b\$/);
    expect(JSON.stringify((await user.get('/users/me')).body)).not.toContain('$2b$');
  });
  it('rejects weak, over-long and duplicate registrations', async () => {
    const user = await createUser();
    const register = (body: object) =>
      api()
        .post('/api/v1/auth/register')
        .send({ name: 'A', email: 'new@example.com', password: PASSWORD, ...body });
    expect((await register({ password: 'short' })).status).toBe(422);
    expect((await register({ password: 'é'.repeat(40) })).body.error.details[0].path).toBe('password');
    expect((await register({ email: user.email.toUpperCase() })).status).toBe(409);
  });
  it('gives the same answer for a wrong password and an unknown email', async () => {
    const user = await createUser();
    const wrong = await api()
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'not the password' });
    const unknown = await api()
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@example.com', password: 'not the password' });
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });
  it('rejects objects where text is expected', async () => {
    const res = await api()
      .post('/api/v1/auth/login')
      .send({ email: { $gt: '' }, password: { $gt: '' } });
    expect(res.status).toBe(422);
  });
  it('sets an HttpOnly cookie', async () => {
    const user = await createUser();
    const res = await api().post('/api/v1/auth/login').send({ email: user.email, password: PASSWORD });
    expect(String(res.headers['set-cookie'])).toMatch(/HttpOnly.*SameSite=Lax/i);
  });
  it('limits password guessing', async () => {
    const attempt = () =>
      api()
        .post('/api/v1/auth/login')
        .set('x-test-rate-limit', 'on')
        .send({ email: 'target@example.com', password: 'guess' });
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await attempt()).status);
    expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe('sessions', () => {
  it('rotates the refresh token', async () => {
    const user = await createUser();
    const res = await refresh(user.cookie);
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).not.toBe(user.cookie);
    expect((await refresh(sessionCookie(res))).status).toBe(200);
  });
  it('survives two tabs refreshing at once', async () => {
    const user = await createUser();
    const results = await Promise.all([refresh(user.cookie), refresh(user.cookie), refresh(user.cookie)]);
    expect(results.map((res) => res.status)).toEqual([200, 200, 200]);
    expect(results.filter((res) => sessionCookie(res)).length).toBe(1);
  });
  it('ends the session when an old token is reused later', async () => {
    const user = await createUser();
    const next = sessionCookie(await refresh(user.cookie));
    await Session.updateMany({ userId: user.id }, { rotatedAt: new Date(Date.now() - 60_000) });
    expect((await refresh(user.cookie)).body.error.code).toBe('SESSION_REVOKED');
    expect((await refresh(next)).status).toBe(401);
  });
  it('blocks refresh requests from other origins', async () => {
    const user = await createUser();
    expect((await refresh(user.cookie).set('Origin', 'https://evil.example')).status).toBe(403);
  });
  it('logs out', async () => {
    const user = await createUser();
    await api().post('/api/v1/auth/logout').set('Cookie', user.cookie).expect(204);
    expect((await refresh(user.cookie)).status).toBe(401);
  });
  it('rejects missing and altered access tokens', async () => {
    const user = await createUser();
    expect((await api().get('/api/v1/memories')).status).toBe(401);
    const [head, , signature] = user.token.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: '0'.repeat(24), sid: '0'.repeat(24) })).toString(
      'base64url',
    );
    expect(
      (await api().get('/api/v1/memories').set('Authorization', `Bearer ${head}.${forged}.${signature}`))
        .status,
    ).toBe(401);
    const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${forged}.`;
    expect((await api().get('/api/v1/memories').set('Authorization', `Bearer ${none}`)).status).toBe(401);
  });
});

describe('password changes', () => {
  it('resets once, ends every session and hides unknown addresses', async () => {
    const user = await createUser();
    const known = await api().post('/api/v1/auth/forgot-password').send({ email: user.email });
    const unknown = await api().post('/api/v1/auth/forgot-password').send({ email: 'nobody@example.com' });
    expect(known.body).toEqual(unknown.body);
    await expect.poll(() => testOutbox.some((mail) => mail.to === user.email)).toBe(true);
    const token = /token=([\w-]+)/.exec(testOutbox.find((mail) => mail.to === user.email)!.text)![1]!;
    const reset = () =>
      api().post('/api/v1/auth/reset-password').send({ token, password: 'a brand new password' });
    expect((await reset()).status).toBe(204);
    expect((await reset()).body.error.code).toBe('RESET_INVALID');
    expect((await refresh(user.cookie)).status).toBe(401);
    expect(
      (await api().post('/api/v1/auth/login').send({ email: user.email, password: 'a brand new password' }))
        .status,
    ).toBe(200);
  });
  it('requires the current password and signs out other devices', async () => {
    const user = await createUser();
    const other = sessionCookie(
      await api().post('/api/v1/auth/login').send({ email: user.email, password: PASSWORD }),
    );
    expect(
      (await user.post('/users/me/password', { currentPassword: 'wrong', newPassword: 'another password' }))
        .status,
    ).toBe(422);
    expect(
      (await user.post('/users/me/password', { currentPassword: PASSWORD, newPassword: 'another password' }))
        .status,
    ).toBe(204);
    expect((await refresh(other)).status).toBe(401);
    expect((await refresh(user.cookie)).status).toBe(200);
  });
});

describe('Google accounts', () => {
  const profile = { googleId: 'g-1', email: 'google@example.com', emailVerified: true, name: 'G' };
  it('creates once, then signs in, and refuses to take over an existing account', async () => {
    const first = await signInWithGoogle(profile, '');
    const second = await signInWithGoogle(profile, '');
    if (!('user' in first) || !('user' in second)) throw new Error('Expected a session');
    expect(second.user.id).toBe(first.user.id);
    const user = await createUser();
    await expect(
      signInWithGoogle({ ...profile, googleId: 'g-2', email: user.email }, ''),
    ).rejects.toMatchObject({ code: 'GOOGLE_EMAIL_EXISTS' });
    await expect(
      signInWithGoogle({ ...profile, googleId: 'g-3', email: 'x@example.com', emailVerified: false }, ''),
    ).rejects.toMatchObject({ code: 'GOOGLE_UNVERIFIED' });
  });
});

describe('account deletion', () => {
  it('removes the account and all of its data', async () => {
    const user = await createUser();
    const memory = await user.note('Secret', 'private text');
    expect((await user.delete('/users/me', { confirm: 'DELETE', password: 'wrong' })).status).toBe(422);
    expect((await user.delete('/users/me', { confirm: 'DELETE', password: PASSWORD })).status).toBe(204);
    await inlineIdle();
    const { Memory, DocumentChunk } = await import('../src/modules/memories/memory.model.js');
    expect(await Memory.countDocuments({ userId: user.id })).toBe(0);
    expect(await DocumentChunk.countDocuments({ userId: user.id, memoryId: memory.id })).toBe(0);
    expect(await User.countDocuments({ _id: user.id })).toBe(0);
    expect((await user.get('/users/me')).status).toBe(401);
  });
});
