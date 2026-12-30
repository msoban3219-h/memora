// Starts the API with the test stand-in instead of Gemini, to work on the AI screens without a key.
// Answers are canned and not useful. Run: npm run dev:test-ai -w @memora/api
import { setTimeout as sleep } from 'node:timers/promises';

if (process.env.NODE_ENV === 'production') throw new Error('For development only');
// The stand-in compares words, not meaning, so its scores are lower. Must be set before the settings load.
process.env.RAG_MIN_SIMILARITY = '0.2';
const { setAi } = await import('../src/ai/provider.js');
const { FakeAi } = await import('./fake-ai.js');
const ai = new FakeAi();
ai.answer = async (prompt: string) => {
  await sleep(600);
  const labels = [...prompt.matchAll(/<source id="(S\d+)" title="([^"]*)"/g)];
  return `Test answer. ${labels
    .slice(0, 3)
    .map(([, label, title]) => `This source is called ${title} [${label}].`)
    .join(' ')}\n\n[[SUGGESTION]]\nThis text comes from the test stand-in, not from Gemini.`;
};
setAi(ai);
await import('../src/server.js');
