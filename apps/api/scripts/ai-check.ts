// Makes four small calls to Gemini to prove that the key and model names work. Uses no saved data.
import { createCanvas } from '@napi-rs/canvas';
import { z } from 'zod';
import { getAi } from '../src/ai/provider.js';
import { cosine } from '../src/ai/vectors.js';
import { env } from '../src/config/env.js';

const ai = getAi();
if (!ai) {
  console.error('GEMINI_API_KEY is empty. Add it to .env first.');
  process.exit(1);
}
let failed = false;
async function check(name: string, work: () => Promise<string>) {
  try {
    console.log(`ok    ${name}: ${await work()}`);
  } catch (error) {
    failed = true;
    console.error(`FAIL  ${name}: ${(error as Error).message}`);
  }
}
await check(`Embeddings (${env.AI_EMBEDDING_MODEL})`, async () => {
  const [query, close, far] = await Promise.all([
    ai.embedQuery('How do I speed up database queries?'),
    ai.embedDocument('Add an index on the fields you filter by.', 'MongoDB performance'),
    ai.embedDocument('Simmer the tomatoes for twenty minutes.', 'Pasta sauce'),
  ]);
  return `related ${cosine(query, close).toFixed(2)}, unrelated ${cosine(query, far).toFixed(2)}`;
});
await check(`Structured output (${env.AI_FAST_MODEL})`, async () => {
  const { data } = await ai.structured({
    schema: z.object({ capital: z.string() }),
    system: 'Answer briefly.',
    prompt: 'Capital of France?',
  });
  return data.capital;
});
await check(`Streaming (${env.AI_CHAT_MODEL})`, async () => {
  let text = '';
  let model: string | undefined;
  for await (const part of ai.stream({
    system: 'Answer in one word.',
    turns: [{ role: 'user', content: 'Say hello.' }],
    model: env.AI_CHAT_MODEL,
  })) {
    text += part.text;
    model = part.model;
  }
  if (!text.trim()) throw new Error('The answer was empty');
  return `${text.trim()}${model === env.AI_CHAT_MODEL ? '' : ` (it was busy, so ${model} answered)`}`;
});
await check(`Reading images (${env.AI_FAST_MODEL})`, async () => {
  const canvas = createCanvas(420, 90);
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, 420, 90);
  context.fillStyle = 'black';
  context.font = '40px sans-serif';
  context.fillText('Invoice 4821', 20, 58);
  const { text } = await ai.ocr(canvas.toBuffer('image/png'), 'image/png');
  if (!text.includes('4821')) throw new Error(`Expected "4821" but read "${text}"`);
  return text.trim();
});
process.exit(failed ? 1 : 0);
