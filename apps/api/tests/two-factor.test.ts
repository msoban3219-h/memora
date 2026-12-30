import { OAuth2Client } from 'google-auth-library';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Read once at startup, so they must be set before the app is imported.
vi.hoisted(() => {
  process.env.GOOGLE_CLIENT_ID = 'test-client-id';
  process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
});
const { codeAt, currentStep, matchStep } = await import('../src/modules/auth/totp.js');
const { createChallenge } = await import('../src/modules/auth/tokens.js');
const { decrypt, encrypt } = await import('../src/utils/crypto.js');
const { User } = await import('../src/modules/users/user.model.js');
const { PASSWORD, api, createUser, sessionCookie, useServer } = await import('./helpers.js');
type TestUser = Awaited<ReturnType<typeof createUser>>;

useServer();
afterEach(() => vi.restoreAllMocks());

const login = (user: TestUser) =>
  api().post('/api/v1/auth/login').send({ email: user.email, password: PASSWORD });
const finish = (challenge: string, code: string) =>
  api().post('/api/v1/auth/two-factor').send({ challenge, code });

async function protect(user: TestUser) {
  const setup = await user.post('/users/me/two-factor/setup', { currentPassword: PASSWORD });
  expect(setup.status, JSON.stringify(setup.body)).toBe(200);
  const secret = setup.body.data.secret as string;
  // The previous code is still accepted, which leaves the current one unused for the test itself.
  const enabled = await user.post('/users/me/two-factor/enable', { code: codeAt(secret, currentStep() - 1) });
  expect(enabled.status, JSON.stringify(enabled.body)).toBe(200);
  return { secret, recoveryCodes: enabled.body.data.recoveryCodes as string[] };
}

describe('codes', () => {
  it('matches the RFC 6238 test values', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    expect(codeAt(secret, currentStep(59_000))).toBe('287082');
    expect(codeAt(secret, currentStep(1_111_111_109_000))).toBe('081804');
    expect(codeAt(secret, currentStep(20_000_000_000_000))).toBe('353130');
    expect(matchStep(secret, '287082', 89_000)).toBe(1);
    expect(matchStep(secret, '287082', 120_000)).toBeNull();
  });
  it('ties an encrypted secret to its owner', () => {
    const value = encrypt('secret', 'user-1');
    expect(decrypt(value, 'user-1')).toBe('secret');
    expect(() => decrypt(value, 'user-2')).toThrow();
  });
});

describe('two-factor sign-in', () => {
  it('needs the password to set up, and changes nothing until confirmed', async () => {
    const user = await createUser({ consent: false });
    expect((await user.post('/users/me/two-factor/setup', { currentPassword: 'wrong' })).status).toBe(422);
    const setup = await user.post('/users/me/two-factor/setup', { currentPassword: PASSWORD });
    expect(setup.body.data.uri).toContain(`secret=${setup.body.data.secret}`);
    expect((await user.post('/users/me/two-factor/enable', { code: 'ABCDEF' })).status).toBe(422);
    expect((await login(user)).body.data.accessToken).toBeTruthy();
    const stored = await User.findById(user.id).select('+twoFactor');
    expect(stored?.twoFactor?.secret).not.toContain(setup.body.data.secret);
  });

  it('gives no session for a password alone, and accepts a code only once', async () => {
    const user = await createUser({ consent: false });
    const other = sessionCookie(await login(user));
    const { secret } = await protect(user);
    expect((await user.get('/users/me')).body.data.twoFactorEnabled).toBe(true);
    // The other device, which only used a password, is signed out.
    expect((await api().post('/api/v1/auth/refresh').set('Cookie', other)).status).toBe(401);

    const first = await login(user);
    expect(first.status).toBe(200);
    expect(sessionCookie(first)).toBe('');
    expect(Object.keys(first.body.data)).toEqual(['twoFactorChallenge']);
    const challenge = first.body.data.twoFactorChallenge as string;
    expect((await api().get('/api/v1/users/me').set('Authorization', `Bearer ${challenge}`)).status).toBe(
      401,
    );
    expect((await finish(user.token, '123456')).status).toBe(401);

    const code = codeAt(secret, currentStep());
    const results = await Promise.all([finish(challenge, code), finish(challenge, code)]);
    expect(results.map((res) => res.status).sort()).toEqual([200, 422]);
    expect(sessionCookie(results.find((res) => res.status === 200)!)).not.toBe('');
    expect((await finish(challenge, code)).body.error.code).toBe('WRONG_CODE');
  });

  it('accepts each recovery code once, only for its owner', async () => {
    const user = await createUser({ consent: false });
    const { recoveryCodes } = await protect(user);
    expect(new Set(recoveryCodes).size).toBe(10);
    const challenge = (await login(user)).body.data.twoFactorChallenge as string;
    const stranger = await createUser({ consent: false });
    await protect(stranger);
    expect((await finish(await createChallenge(stranger.id), recoveryCodes[0]!)).status).toBe(422);
    expect((await finish(challenge, recoveryCodes[0]!.toLowerCase())).status).toBe(200);
    expect((await finish(challenge, recoveryCodes[0]!)).status).toBe(422);
    // New codes replace all the old ones.
    const replaced = await user.post('/users/me/two-factor/recovery-codes', { code: recoveryCodes[1] });
    expect(replaced.status).toBe(200);
    expect((await finish(challenge, recoveryCodes[2]!)).status).toBe(422);
    expect((await finish(challenge, replaced.body.data.recoveryCodes[0])).status).toBe(200);
  });

  it('cannot be replaced or turned off without a code', async () => {
    const user = await createUser({ consent: false });
    const { secret } = await protect(user);
    expect((await user.post('/users/me/two-factor/setup', { currentPassword: PASSWORD })).status).toBe(409);
    expect((await user.post('/users/me/two-factor/disable', { code: 'AAAAA-AAAAA' })).status).toBe(422);
    const code = codeAt(secret, currentStep());
    expect((await user.post('/users/me/two-factor/disable', { code })).status).toBe(204);
    expect((await login(user)).body.data.accessToken).toBeTruthy();
  });

  it('limits guesses per account, wherever they come from', async () => {
    const user = await createUser({ consent: false });
    await protect(user);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      // A new challenge each time must not reset the limit.
      const guess = finish(await createChallenge(user.id), 'WRONG-CODES').set('x-test-rate-limit', 'on');
      statuses.push((await guess).status);
    }
    expect(statuses).toEqual([...Array<number>(10).fill(422), 429]);
  });
});

describe('Google sign-in', () => {
  // Google itself is replaced here. Everything on our side of the redirects is real.
  async function viaGoogle(sub: string, changeState = false) {
    const start = await api().get('/api/v1/auth/google');
    const target = new URL(start.headers.location!);
    expect(target.origin).toBe('https://accounts.google.com');
    expect(target.searchParams.get('code_challenge_method')).toBe('S256');
    expect(target.searchParams.get('redirect_uri')).toBe('http://localhost:5173/api/v1/auth/google/callback');
    vi.spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { id_token: 'token' },
      res: null,
    } as never);
    vi.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValue({
      getPayload: () => ({ sub, email: `${sub}@example.com`, email_verified: true, name: 'Grace' }),
    } as never);
    const state = changeState ? 'forged' : target.searchParams.get('state')!;
    const cookie = (start.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
    return api().get('/api/v1/auth/google/callback').query({ code: 'c', state }).set('Cookie', cookie);
  }

  it('creates an account and a session', async () => {
    const res = await viaGoogle('g-new');
    expect(res.headers.location).toBe('http://localhost:5173/app');
    const session = await api().post('/api/v1/auth/refresh').set('Cookie', sessionCookie(res));
    expect(session.body.data.user).toMatchObject({ email: 'g-new@example.com', hasPassword: false });
  });
  it('refuses a request that this browser did not start', async () => {
    const res = await viaGoogle('g-forged', true);
    expect(res.headers.location).toContain('error=google_failed');
    expect(sessionCookie(res)).toBe('');
  });
  it('still asks for the second step', async () => {
    const user = await createUser({ consent: false });
    await User.updateOne({ _id: user.id }, { googleId: 'g-protected' });
    const { recoveryCodes } = await protect(user);
    const res = await viaGoogle('g-protected');
    expect(sessionCookie(res)).toBe('');
    const challenge = res.headers.location!.split('#challenge=')[1]!;
    expect((await finish(challenge, recoveryCodes[0]!)).body.data.user.id).toBe(user.id);
  });
});
