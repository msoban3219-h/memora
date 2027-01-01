import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/errors.js';

const SKIP_MS = 2 * 60_000;
const busyUntil = new Map<string, number>();

function statusOf(error: unknown): number {
  const { statusCode, status } = error as { statusCode?: unknown; status?: unknown };
  return Number(statusCode ?? status);
}
/** Overload is worth trying another model for. A wrong key or a bad request is not. */
const isBusy = (error: unknown) => [429, 500, 502, 503, 504].includes(statusOf(error));

/** The requested model first, then the others. Either configured model can stand in for the other. */
export const modelOrder = (requested: string, quick = false): string[] => [
  ...new Set([requested, env.AI_FAST_MODEL, ...(quick ? [] : [env.AI_CHAT_MODEL])]),
];

/**
 * Streams from the first model that starts answering within `patienceMs`. A model that was busy or silent
 * is skipped for two minutes. Once a part has arrived the model is never changed, so that answers are not mixed.
 */
export async function* streamWithFallback<T>(
  models: string[],
  open: (model: string, signal: AbortSignal) => Promise<AsyncIterable<T>>,
  { patienceMs, signal }: { patienceMs: number; signal?: AbortSignal },
): AsyncGenerator<{ part: T; model: string }> {
  const unique = [...new Set(models)];
  const ready = unique.filter((model) => (busyUntil.get(model) ?? 0) <= Date.now());
  for (const model of ready.length ? ready : unique) {
    const silence = new AbortController();
    const timer = setTimeout(() => silence.abort(), patienceMs);
    let started = false;
    try {
      const stream = await open(model, signal ? AbortSignal.any([signal, silence.signal]) : silence.signal);
      for await (const part of stream) {
        started = true;
        clearTimeout(timer);
        yield { part, model };
      }
      return;
    } catch (error) {
      if (started || signal?.aborted || !(silence.signal.aborted || isBusy(error))) throw error;
      busyUntil.set(model, Date.now() + SKIP_MS);
      logger.warn(
        { model, silent: silence.signal.aborted, status: statusOf(error) || undefined },
        'AI model is busy',
      );
    } finally {
      clearTimeout(timer);
    }
  }
  throw new AppError(503, 'AI_BUSY', 'The AI service is busy right now. Please try again in a few minutes.');
}
/** For tests. */
export const forgetBusyModels = () => busyUntil.clear();
