import { setTimeout as sleep } from 'node:timers/promises';
import mongoose, { type ClientSession } from 'mongoose';
import { env } from './env.js';
import { logger } from './logger.js';

mongoose.set('strictQuery', 'throw');

export async function connectDatabase(uri = env.MONGODB_URI): Promise<void> {
  for (;;) {
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, maxPoolSize: 20 });
      break;
    } catch (error) {
      // In production the host restarts the process. In development the database may still be starting.
      if (env.NODE_ENV !== 'development') throw error;
      logger.warn('Cannot reach MongoDB. Is "npm run db" running? Trying again.');
      await mongoose.disconnect();
      await sleep(1000);
    }
  }
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  logger.info('MongoDB connected');
}

export const disconnectDatabase = () => mongoose.disconnect();

/** Runs work in a transaction. The callback may run again, so it must not call external services. */
export async function transaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  return mongoose.connection.transaction(work) as Promise<T>;
}
