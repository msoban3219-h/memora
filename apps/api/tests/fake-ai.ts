import type { AiProvider, ChatTurn, StreamPart } from '../src/ai/provider.js';

const DIMENSIONS = 768;
// Gives different words one meaning, so tests can tell semantic search from keyword search.
const CONCEPTS: Record<string, string> = {
  blockchain: 'crypto-ledger',
  ledger: 'crypto-ledger',
  distributed: 'crypto-ledger',
  security: 'safety',
  attacks: 'safety',
  protection: 'safety',
  database: 'db',
  mongodb: 'db',
  indexing: 'index',
  indexes: 'index',
  index: 'index',
};
const STOP = new Set(
  'a an the of and or to in is are was were did i my me what which how where that this it for about on with title text none question answering query task saved save'.split(
    ' ',
  ),
);

function embed(input: string): number[] {
  const vector = new Array<number>(DIMENSIONS).fill(0);
  for (const raw of input.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (STOP.has(raw)) continue;
    const word = CONCEPTS[raw] ?? raw;
    let hash = 7;
    for (const char of word) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    vector[hash % DIMENSIONS]! += 1;
  }
  const length = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => value / length);
}

const usage = { inputTokens: 10, outputTokens: 5 };

/** Deterministic replacement for Gemini. Used only by automated tests. */
export class FakeAi implements AiProvider {
  /** What the "model" writes. Receives the full prompt, so tests can inspect it. */
  answer: (prompt: string, system: string) => string | Promise<string> = () =>
    'The answer is in your notes [S1].';
  plan: Record<string, unknown> = {};
  ocrText = 'Text read from the scanned page by OCR';
  failEmbedding: Error | null = null;
  failStream: Error | null = null;
  prompts: string[] = [];
  histories: ChatTurn[][] = [];
  ocrCalls = 0;

  embedDocument(text: string, title: string) {
    return this.embedQuery(`${title} ${text}`);
  }
  async embedQuery(text: string) {
    if (this.failEmbedding) throw this.failEmbedding;
    return embed(text);
  }
  async structured<T extends Record<string, unknown>>(request: {
    schema: { parse(value: unknown): T };
    prompt: string;
  }) {
    this.prompts.push(request.prompt);
    const question = /Question: ([\s\S]*)$/.exec(request.prompt)?.[1] ?? '';
    const all = {
      intent: 'search',
      query: question,
      type: null,
      from: null,
      to: null,
      count: 1,
      category: 'Web Development',
      tags: ['React', 'frontend'],
      keywords: ['hooks'],
      summary: 'A short summary.',
      themes: [{ name: 'Learning', detail: 'You saved study notes.' }],
      suggestions: ['Group them'],
      ...this.plan,
    };
    return { data: request.schema.parse(all), usage };
  }
  async *stream(request: {
    system: string;
    turns: ChatTurn[];
    signal?: AbortSignal;
  }): AsyncGenerator<StreamPart> {
    if (this.failStream) throw this.failStream;
    this.histories.push(request.turns);
    const prompt = request.turns[request.turns.length - 1]!.content;
    this.prompts.push(prompt);
    const text = await this.answer(prompt, request.system);
    for (const part of text.match(/[\s\S]{1,12}/g) ?? []) {
      request.signal?.throwIfAborted();
      yield { text: part };
    }
    yield { text: '', usage };
  }
  async ocr() {
    this.ocrCalls++;
    return { text: this.ocrText, usage };
  }
}
