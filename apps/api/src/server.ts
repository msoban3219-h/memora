import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { closeRedis, getRedis } from './config/redis.js';
import { handlers } from './jobs/handlers.js';
import { closeQueues, startInlineRunner } from './jobs/queue.js';
import { onShutdown } from './utils/shutdown.js';

await connectDatabase();
let stopInline: () => void = () => undefined;
if (!getRedis()) {
  logger.warn('REDIS_URL is not set: jobs run inside the API process. Use this for development only.');
  stopInline = startInlineRunner(handlers);
}
if (!env.GEMINI_API_KEY)
  logger.warn('GEMINI_API_KEY is not set: AI features are off, keyword search still works.');

const server = createApp().listen(env.PORT, () =>
  logger.info(`API ready at ${env.API_URL} (docs at /api/docs)`),
);

onShutdown(async () => {
  stopInline();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeIdleConnections();
  });
  await closeQueues();
  await closeRedis();
  await disconnectDatabase();
});
