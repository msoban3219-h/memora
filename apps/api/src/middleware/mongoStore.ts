import type { ClientRateLimitInfo, Options, Store } from 'express-rate-limit';
import mongoose from 'mongoose';
import { sha256 } from '../utils/crypto.js';

interface Counter {
  _id: string;
  hits: number;
  expiresAt: Date;
}

/**
 * Counts requests in MongoDB, for hosts without Redis that run many copies of the API at once.
 * Keys contain addresses and emails, so only their hashes are stored.
 */
export class MongoRateLimitStore implements Store {
  private windowMs = 60_000;
  private indexed: Promise<unknown> | null = null;
  constructor(readonly prefix: string) {}

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }
  private get counters() {
    return mongoose.connection.collection<Counter>('ratelimits');
  }
  private id = (key: string) => `${this.prefix}:${sha256(key)}`;

  async increment(key: string): Promise<ClientRateLimitInfo> {
    // MongoDB removes old counters by itself. The query below does not depend on when that happens.
    this.indexed ??= this.counters.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.indexed;
    const active = { $gt: ['$expiresAt', '$$NOW'] };
    const count = () =>
      this.counters.findOneAndUpdate(
        { _id: this.id(key) },
        [
          {
            $set: {
              hits: { $cond: [active, { $add: ['$hits', 1] }, 1] },
              expiresAt: { $cond: [active, '$expiresAt', { $add: ['$$NOW', this.windowMs] }] },
            },
          },
        ],
        { upsert: true, returnDocument: 'after' },
      );
    // Two first requests at the same moment can both try to insert. The second attempt then updates.
    const counter = await count().catch((error: { code?: number }) => {
      if (error.code === 11000) return count();
      throw error;
    });
    return { totalHits: counter!.hits, resetTime: counter!.expiresAt };
  }
  async decrement(key: string): Promise<void> {
    await this.counters.updateOne({ _id: this.id(key), hits: { $gt: 0 } }, { $inc: { hits: -1 } });
  }
  async resetKey(key: string): Promise<void> {
    await this.counters.deleteOne({ _id: this.id(key) });
  }
}
