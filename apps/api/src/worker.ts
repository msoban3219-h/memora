import { connectDatabase, disconnectDatabase } from './config/database.js';
import { logger } from './config/logger.js';
import { closeRedis } from './config/redis.js';
import { handlers } from './jobs/handlers.js';
import { startWorkers } from './jobs/queue.js';
import { onShutdown } from './utils/shutdown.js';

await connectDatabase();
const stop = await startWorkers(handlers);
logger.info('Worker ready');

onShutdown(async () => {
  // Waits for running jobs. Jobs that are cut off are picked up again by BullMQ.
  await stop();
  await closeRedis();
  await disconnectDatabase();
});
