import { logger } from '../config/logger.js';
import { getRedis } from '../config/redis.js';
import { generateInsight, usersWithRecentMemories } from '../modules/insights/insight.service.js';
import { Memory, ProcessingJob } from '../modules/memories/memory.model.js';
import { purgeMemory, purgeUser, requestReindexAll, TRASH_DAYS } from '../modules/memories/purge.service.js';
import { User } from '../modules/users/user.model.js';
import { ingest } from './ingest.js';
import { enqueue, type Handlers } from './queue.js';

/**
 * Repairs anything that fell between two systems: records saved in MongoDB whose queue message was lost,
 * trash that is due for deletion, and accounts whose removal was interrupted.
 */
async function sweep(): Promise<void> {
  const now = Date.now();
  const stuck = await ProcessingJob.find({
    $or: [
      { state: 'queued', updatedAt: { $lt: new Date(now - 2 * 60_000) } },
      // Without a separate worker, a host may stop a job after five minutes.
      { state: 'running', updatedAt: { $lt: new Date(now - (getRedis() ? 30 : 6) * 60_000) } },
    ],
  })
    .setOptions({ allTenants: true })
    .limit(200);
  for (const job of stuck) {
    await enqueue('ingest', { userId: job.userId.toString(), jobId: job.id as string }, job.id as string);
  }

  const expired = await Memory.find({
    $or: [
      { deletedAt: { $lt: new Date(now - TRASH_DAYS * 86_400_000) } },
      { purgeRequestedAt: { $ne: null } },
    ],
  })
    .setOptions({ allTenants: true })
    .select('userId')
    .limit(500);
  for (const memory of expired) {
    await enqueue(
      'purge-memory',
      { userId: memory.userId.toString(), memoryId: memory.id as string },
      memory.id as string,
    );
  }

  for (const user of await User.find({ deletedAt: { $ne: null } }).limit(50)) {
    await enqueue('purge-user', { userId: user.id as string }, user.id as string);
  }
  if (stuck.length) logger.info({ count: stuck.length }, 'Re-queued unfinished processing jobs');
}

export const handlers: Handlers = {
  ingest,
  sweep,
  'reindex-user': ({ userId }) => requestReindexAll(userId),
  'purge-memory': ({ userId, memoryId }) => purgeMemory(userId, memoryId),
  'purge-user': ({ userId }) => purgeUser(userId),
  insight: async ({ userId }) => {
    await generateInsight(userId);
  },
  'weekly-insights': async () => {
    for (const userId of await usersWithRecentMemories()) await enqueue('insight', { userId }, userId);
  },
};
