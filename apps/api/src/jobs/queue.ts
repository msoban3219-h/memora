import { Queue, UnrecoverableError, Worker, type Job } from 'bullmq';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { getRedis } from '../config/redis.js';
import { PermanentJobError } from '../utils/errors.js';

export interface JobData {
  ingest: { userId: string; jobId: string };
  'reindex-user': { userId: string };
  'purge-memory': { userId: string; memoryId: string };
  'purge-user': { userId: string };
  insight: { userId: string };
  'weekly-insights': Record<string, never>;
  sweep: Record<string, never>;
}
export type JobName = keyof JobData;
export interface Attempt {
  isLast: boolean;
}
export type Handlers = { [N in JobName]: (data: JobData[N], attempt: Attempt) => Promise<void> };

const ATTEMPTS = 4;
const BACKOFF_MS = 5_000;

// Slow documents get their own queue so that they cannot delay deletions or insights.
const queueFor = (name: JobName) => (name === 'ingest' ? 'memora-documents' : 'memora-maintenance');
const queues = new Map<string, Queue>();
function getQueue(name: string): Queue {
  let queue = queues.get(name);
  if (!queue) {
    queue = new Queue(name, { connection: getRedis()! });
    queues.set(name, queue);
  }
  return queue;
}

/**
 * Adds a background job. With `dedupeId`, a job that is already waiting or running is not added twice.
 */
export async function enqueue<N extends JobName>(
  name: N,
  data: JobData[N],
  dedupeId?: string,
): Promise<void> {
  if (!getRedis()) {
    inlineAdd(name, data, dedupeId);
    return;
  }
  await getQueue(queueFor(name)).add(name, data, {
    attempts: ATTEMPTS,
    backoff: { type: 'exponential', delay: BACKOFF_MS },
    removeOnComplete: true,
    removeOnFail: true,
    ...(dedupeId ? { jobId: `${name}-${dedupeId}` } : {}),
  });
}

/** Starts BullMQ workers. Called by worker.ts. */
export async function startWorkers(handlers: Handlers): Promise<() => Promise<void>> {
  const connection = getRedis();
  if (!connection)
    throw new Error('The worker needs REDIS_URL. Without Redis, jobs run inside the API process.');

  const process = async (job: Job) => {
    const handler = handlers[job.name as JobName] as (data: unknown, attempt: Attempt) => Promise<void>;
    try {
      await handler(job.data, { isLast: job.attemptsMade + 1 >= (job.opts.attempts ?? 1) });
    } catch (error) {
      if (error instanceof PermanentJobError) throw new UnrecoverableError(error.message);
      throw error;
    }
  };
  const workers = [
    new Worker('memora-documents', process, {
      connection,
      concurrency: 2,
      lockDuration: 120_000,
    }),
    new Worker('memora-maintenance', process, { connection, concurrency: 2 }),
  ];
  for (const worker of workers) {
    worker.on('failed', (job, error) => logger.warn({ err: error, job: job?.name }, 'Job attempt failed'));
    worker.on('error', (error) => logger.error({ err: error }, 'Worker error'));
  }
  const maintenance = getQueue('memora-maintenance');
  await maintenance.upsertJobScheduler('sweep', { every: 5 * 60_000 }, { name: 'sweep', data: {} });
  await maintenance.upsertJobScheduler(
    'weekly-insights',
    { pattern: '0 6 * * 1', tz: 'UTC' },
    { name: 'weekly-insights', data: {} },
  );

  return async () => {
    await Promise.all(workers.map((worker) => worker.close()));
    await closeQueues();
  };
}
export async function closeQueues(): Promise<void> {
  await Promise.all([...queues.values()].map((queue) => queue.close()));
  queues.clear();
}

/*
 * ---- In-process runner, used when REDIS_URL is not set ----
 * Every document job is also a record in MongoDB. If the process stops halfway, the sweep starts it again.
 */

interface InlineJob {
  name: JobName;
  data: unknown;
  key: string | null;
  attempt: number;
}
let inlineHandlers: Handlers | null = null;
const waiting: InlineJob[] = [];
const activeKeys = new Set<string>();
let running: Promise<void> | null = null;
const retries = new Set<Promise<void>>();
let keepAlive: (work: Promise<unknown>) => void = () => undefined;
/** Serverless hosts stop a process after its response. This tells them what to wait for. */
export function setKeepAlive(next: typeof keepAlive): void {
  keepAlive = next;
}
/** For work that continues after the response and handles its own errors. */
export const inBackground = (work: Promise<unknown>): void => keepAlive(work);

function inlineAdd(name: JobName, data: unknown, dedupeId?: string): void {
  const key = dedupeId ? `${name}-${dedupeId}` : null;
  if (key && activeKeys.has(key)) return;
  if (key) activeKeys.add(key);
  waiting.push({ name, data, key, attempt: 1 });
  if (inlineHandlers) {
    running ??= runInline();
    keepAlive(inlineIdle());
  }
}

async function runInline(): Promise<void> {
  // Let the current request finish first.
  await new Promise((resolve) => setImmediate(resolve));
  let job: InlineJob | undefined;
  while ((job = waiting.shift())) {
    const handler = inlineHandlers![job.name] as (data: unknown, attempt: Attempt) => Promise<void>;
    try {
      await handler(job.data, { isLast: job.attempt >= ATTEMPTS });
      if (job.key) activeKeys.delete(job.key);
    } catch (error) {
      if (!(error instanceof PermanentJobError) && job.attempt < ATTEMPTS) {
        const retry = { ...job, attempt: job.attempt + 1 };
        const delay = env.NODE_ENV === 'test' ? 0 : BACKOFF_MS * 2 ** (job.attempt - 1);
        if (delay === 0) waiting.push(retry);
        else {
          const later = new Promise<void>((resolve) => {
            setTimeout(() => {
              retries.delete(later);
              waiting.push(retry);
              running ??= runInline();
              resolve();
            }, delay).unref();
          });
          retries.add(later);
        }
      } else {
        if (job.key) activeKeys.delete(job.key);
        if (!(error instanceof PermanentJobError)) logger.error({ err: error, job: job.name }, 'Job failed');
      }
    }
  }
  running = null;
}

export function startInlineRunner(handlers: Handlers, { timer = true } = {}): () => void {
  inlineHandlers = handlers;
  if (waiting.length) running ??= runInline();
  if (env.NODE_ENV === 'test' || !timer) return () => undefined;
  void enqueue('sweep', {}, 'sweep');
  const interval = setInterval(() => void enqueue('sweep', {}, 'sweep'), 5 * 60_000);
  return () => clearInterval(interval);
}
/** Resolves when all background work is done, including retries that are still waiting. */
export async function inlineIdle(): Promise<void> {
  while (running || retries.size) await (running ?? Promise.race(retries));
}
