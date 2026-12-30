// Runs only the API, for development. In production Next.js runs it through handler.ts.
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { closeRedis, getRedis } from './config/redis.js';
import { handlers } from './jobs/handlers.js';
import { closeQueues, startInlineRunner } from './jobs/queue.js';
import { onShutdown } from './utils/shutdown.js';

await connectDatabase();
let stopJobs: () => void = () => undefined;
if (!getRedis()) {
  stopJobs = startInlineRunner(handlers);
}
if (!env.GEMINI_API_KEY)
  logger.warn('GEMINI_API_KEY is not set: AI features are off, keyword search still works.');

const server = createApp().listen(env.PORT, () =>
  logger.info(`API ready at http://localhost:${env.PORT} (docs at ${env.WEB_URL}/api/docs/)`),
);

onShutdown(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeIdleConnections();
  });
  stopJobs();
  await closeQueues();
  await closeRedis();
  await disconnectDatabase();
});
