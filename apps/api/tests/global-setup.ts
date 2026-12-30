import { rm } from 'node:fs/promises';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  interface ProvidedContext {
    mongoUri: string;
  }
}

export default async function setup(project: TestProject) {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
    // Downloaded once from mongodb.org and cached. 7.0 is the newest series that runs on Windows 10.
    binary: { version: process.env.MONGOMS_VERSION ?? '7.0.28' },
  });
  project.provide('mongoUri', replSet.getUri());
  return async () => {
    await replSet.stop();
    await rm('../../.data/test-files', { recursive: true, force: true });
  };
}
