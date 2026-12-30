import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { closeRedis, getRedis } from './config/redis.js';
import { handlers } from './jobs/handlers.js';
import { closeQueues, startInlineRunner, startWorkers } from './jobs/queue.js';
import { onShutdown } from './utils/shutdown.js';

await connectDatabase();
let stopJobs: () => void | Promise<void> = () => undefined;
if (!getRedis()) {
  logger.warn('REDIS_URL is not set: jobs run inside the API process. Use this for development only.');
  stopJobs = startInlineRunner(handlers);
}
if (!env.GEMINI_API_KEY)
  logger.warn('GEMINI_API_KEY is not set: AI features are off, keyword search still works.');

const server = createApp().listen(env.PORT, () =>
  logger.info(`API ready at ${env.API_URL} (docs at /api/docs)`),
);

onShutdown(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeIdleConnections();
  });
  // Waits for running jobs. Jobs that are cut off are picked up again by BullMQ.
  await stopJobs();
  await closeQueues();
  await closeRedis();
  await disconnectDatabase();
});

// Started last, so that the site still answers while Redis is starting.
if (env.RUN_WORKER && getRedis()) {
  // One document at a time, so that requests still get memory and processor time.
  stopJobs = await startWorkers(handlers, 1);
  logger.info('Worker ready inside the API process');
}
