import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';
import { createApp } from './app.js';
import { connectDatabase } from './config/database.js';
import { logger } from './config/logger.js';
import { getRedis } from './config/redis.js';
import { handlers } from './jobs/handlers.js';
import { enqueue, setKeepAlive, startInlineRunner } from './jobs/queue.js';

const SWEEP_EVERY_MS = 5 * 60_000;
let starting: Promise<Express> | null = null;
let lastSweep = 0;

async function start(): Promise<Express> {
  await connectDatabase();
  if (!getRedis()) startInlineRunner(handlers, { timer: false });
  return createApp();
}

/**
 * Runs the whole API inside another server, which is Next.js here. One copy of it serves many requests, so
 * the database connection is made once. `waitUntil` asks the host not to stop before background work is done.
 */
export async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  waitUntil: (work: Promise<unknown>) => void,
): Promise<void> {
  let app: Express;
  try {
    app = await (starting ??= start());
  } catch (error) {
    starting = null;
    logger.error({ err: error }, 'The API could not start');
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        success: false,
        error: { code: 'STARTING', message: 'Memora is not available right now. Please try again soon.' },
      }),
    );
    return;
  }
  setKeepAlive(waitUntil);
  // There is no timer on hosts that pause between requests, so visits trigger the clean-up.
  if (!getRedis() && Date.now() - lastSweep > SWEEP_EVERY_MS) {
    lastSweep = Date.now();
    await enqueue('sweep', {}, 'sweep');
  }
  await new Promise<void>((resolve) => {
    res.once('close', resolve);
    app(req, res);
  });
}
