import { logger } from '../config/logger.js';

/** Finishes current work on SIGTERM or SIGINT, with a hard limit so that a deployment cannot hang. */
export function onShutdown(close: () => Promise<void>): void {
  let closing = false;
  const handle = (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'Shutting down');
    setTimeout(() => process.exit(1), 25_000).unref();
    close().then(
      () => process.exit(0),
      (error: unknown) => {
        logger.error({ err: error }, 'Shutdown failed');
        process.exit(1);
      },
    );
  };
  process.on('SIGTERM', handle);
  process.on('SIGINT', handle);
}
