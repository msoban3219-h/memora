import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import { env } from '../config/env.js';
import { getRedis } from '../config/redis.js';
import { verifyChallenge } from '../modules/auth/tokens.js';
import { AppError } from '../utils/errors.js';
import { MongoRateLimitStore } from './mongoStore.js';

const byIp = (req: Request) => ipKeyGenerator(req.ip ?? 'unknown');

function limiter(
  name: string,
  limit: number,
  windowMs: number,
  key: (req: Request) => string | Promise<string>,
  shared = true,
): RequestHandler {
  const redis = getRedis();
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: key,
    // Tests opt in per request, so unrelated tests cannot exhaust each other's budget.
    skip: (req) => env.NODE_ENV === 'test' && req.headers['x-test-rate-limit'] !== 'on',
    ...(redis
      ? {
          store: new RedisStore({
            prefix: `rl:${name}:`,
            sendCommand: (command: string, ...args: string[]) =>
              redis.call(command, ...args) as Promise<RedisReply>,
          }),
        }
      : shared && env.NODE_ENV === 'production'
        ? { store: new MongoRateLimitStore(name) }
        : {}),
    handler: () => {
      throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Please wait a moment and try again.');
    },
  });
}

const MINUTE = 60_000;
// Counted in memory when there is no Redis, because a database write for every request costs more than it protects.
export const apiLimiter = limiter('api', 600, MINUTE, byIp, false);
/** Limits password guessing per address and account. */
export const loginLimiter = limiter('login', 10, 15 * MINUTE, (req) => {
  const body = req.body as { email?: unknown } | undefined;
  return `${byIp(req)}|${String(body?.email ?? '')
    .toLowerCase()
    .slice(0, 254)}`;
});
export const authLimiter = limiter('auth', 30, 15 * MINUTE, byIp);
/** Limits code guessing per account, whichever address the guesses come from. */
export const twoFactorLimiter = limiter('2fa', 10, 15 * MINUTE, async (req) => {
  if (req.auth) return req.auth.userId;
  const { challenge } = (req.body ?? {}) as { challenge?: unknown };
  return verifyChallenge(String(challenge)).catch(() => byIp(req));
});
export const uploadLimiter = limiter('upload', 60, 10 * MINUTE, (req) => req.auth?.userId ?? byIp(req));
export const aiLimiter = limiter('ai', 20, MINUTE, (req) => req.auth?.userId ?? byIp(req));
