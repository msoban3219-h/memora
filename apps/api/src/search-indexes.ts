// Prepares MongoDB Atlas for SEARCH_DRIVER=atlas. Run once, and again after changing an index definition.
import { ensureSearchIndexes } from './ai/search/atlas.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';

await connectDatabase();
try {
  await ensureSearchIndexes(console.log);
  console.log('Ready. Set SEARCH_DRIVER=atlas.');
} finally {
  await disconnectDatabase();
}
