import { Redis } from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

let client: Redis | null = null;

/** Shared connection, or null when Redis is not configured (development and tests only). */
export function getRedis(): Redis | null {
  if (!env.REDIS_URL) return null;
  if (!client) {
    client = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    client.on('error', (error) => logger.error({ err: error }, 'Redis error'));
  }
  return client;
}

export async function closeRedis(): Promise<void> {
  await client?.quit();
  client = null;
}
