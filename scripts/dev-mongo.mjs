// Runs a private single-node MongoDB replica set for development.
// It uses its own port and data folder, so it never touches an installed MongoDB service.
// A replica set is required because Memora uses transactions.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { MongoClient } from 'mongodb';
import { MongoBinary } from 'mongodb-memory-server-core';

const PORT = Number(process.env.DEV_MONGO_PORT ?? 27018);
const dbPath = path.resolve('.data/mongo');

// "npm run dev" starts this too. If a database is already running, use it and just stay alive.
const running = await new Promise((resolve) => {
  const socket = connect(PORT, '127.0.0.1');
  const finish = (value) => {
    socket.destroy();
    resolve(value);
  };
  socket.once('connect', () => finish(true));
  socket.once('error', () => finish(false));
});
if (running) {
  console.log(`MongoDB is already running on port ${PORT}, so that one is used.`);
  setInterval(() => undefined, 60_000);
  await new Promise(() => undefined);
}

// Set MONGOD_PATH to use your own binary. Otherwise a private copy is downloaded once and cached.
// Version 7.0 is used because newer series do not start on Windows 10.
const mongod =
  process.env.MONGOD_PATH ??
  (await MongoBinary.getPath({ version: process.env.MONGOMS_VERSION ?? '7.0.28' }));

mkdirSync(dbPath, { recursive: true });
const child = spawn(
  mongod,
  [
    '--replSet',
    'rs0',
    '--port',
    String(PORT),
    '--bind_ip',
    '127.0.0.1',
    '--dbpath',
    dbPath,
    '--wiredTigerCacheSizeGB',
    '0.25',
    '--quiet',
  ],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);
child.on('error', (error) => {
  console.error('Could not start mongod. Install MongoDB or set MONGOD_PATH.', error.message);
  process.exit(1);
});
child.on('exit', (code) => {
  console.log(`MongoDB stopped (code ${code}).`);
  process.exit(code ?? 0);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill());

const client = new MongoClient(`mongodb://127.0.0.1:${PORT}/?directConnection=true`, {
  serverSelectionTimeoutMS: 30_000,
});
await client.connect();
try {
  await client.db('admin').command({
    replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${PORT}` }] },
  });
} catch (error) {
  if (error.codeName !== 'AlreadyInitialized') throw error;
}
await client.close();
console.log(`MongoDB ready: mongodb://127.0.0.1:${PORT}/memora?replicaSet=rs0  (Ctrl+C to stop)`);
