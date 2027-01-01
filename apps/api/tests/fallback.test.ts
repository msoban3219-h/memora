import { beforeEach, describe, expect, it } from 'vitest';
import { forgetBusyModels, modelOrder, streamWithFallback } from '../src/ai/fallback.js';
import { env } from '../src/config/env.js';

const failure = (statusCode: number) => Object.assign(new Error('from the vendor'), { statusCode });
const parts = async function* (...items: (string | Error)[]) {
  for (const item of items) {
    await Promise.resolve();
    if (item instanceof Error) throw item;
    yield item;
  }
};
const silent = (signal: AbortSignal) =>
  new Promise<never>((_resolve, reject) =>
    signal.addEventListener('abort', () => reject(new Error('aborted'))),
  );

describe('model fallback', () => {
  let tried: string[];
  beforeEach(() => {
    forgetBusyModels();
    tried = [];
  });
  const run = async (
    first: (signal: AbortSignal) => Promise<AsyncIterable<string>>,
    second = () => Promise.resolve<AsyncIterable<string>>(parts('from second')),
    signal?: AbortSignal,
  ) => {
    const received: string[] = [];
    const open = (model: string, inner: AbortSignal) => {
      tried.push(model);
      return model === 'first' ? first(inner) : second();
    };
    for await (const { part, model } of streamWithFallback(['first', 'second'], open, {
      patienceMs: 30,
      signal,
    }))
      received.push(`${model}: ${part}`);
    return received;
  };

  it('always has another model to try, also when the fast one was chosen', () => {
    const { AI_CHAT_MODEL: chat, AI_FAST_MODEL: fast } = env;
    expect(modelOrder(chat)).toEqual([chat, fast]);
    expect(modelOrder(fast)).toEqual([fast, chat]);
    expect(modelOrder(fast, true)).toEqual([fast]);
  });
  it('stays with the chosen model when it works', async () => {
    expect(await run(() => Promise.resolve(parts('a', 'b')))).toEqual(['first: a', 'first: b']);
  });
  it('uses the next model when the first is busy, and skips the busy one for a while', async () => {
    const busy = () => Promise.reject(failure(503));
    expect(await run(busy)).toEqual(['second: from second']);
    await run(busy);
    expect(tried).toEqual(['first', 'second', 'second']);
  });
  it('does not wait for a silent model', async () => {
    expect(await run(silent)).toEqual(['second: from second']);
  });
  it('never mixes two models in one answer', async () => {
    await expect(run(() => Promise.resolve(parts('half', failure(503))))).rejects.toThrow('from the vendor');
    expect(tried).toEqual(['first']);
  });
  it('does not hide a wrong key or a bad request', async () => {
    await expect(run(() => Promise.reject(failure(400)))).rejects.toThrow('from the vendor');
    expect(tried).toEqual(['first']);
  });
  it('stops when the person stops the answer', async () => {
    const stop = new AbortController();
    const running = run(silent, undefined, stop.signal);
    stop.abort();
    await expect(running).rejects.toThrow('aborted');
    expect(tried).toEqual(['first']);
  });
  it('gives a clear message when every model is busy', async () => {
    const busy = () => Promise.reject(failure(503));
    await expect(run(busy, busy)).rejects.toMatchObject({ code: 'AI_BUSY' });
  });
});
