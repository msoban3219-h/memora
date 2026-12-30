import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { getRedis } from './config/redis.js';
import { enqueue } from './jobs/queue.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { apiRouter } from './modules/routes.js';
import { buildOpenApi } from './openapi.js';
import { safeEqual } from './utils/crypto.js';
import { withTimeout } from './utils/text.js';

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');

  app.use(
    pinoHttp({
      logger,
      genReqId: () => randomUUID(),
      serializers: {
        // Share tokens, file tokens and search text appear in URLs, so only the path shape is logged.
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url.split('?')[0]?.replace(/\/(shares|files)\/[^/]{20,}/, '/$1/[token]'),
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
      autoLogging: { ignore: (req) => req.url?.startsWith('/api/health') ?? false },
    }),
  );
  app.get('/api/health/live', (_req, res) => void res.json({ status: 'ok' }));
  app.get('/api/health/ready', async (_req, res) => {
    const check = async (work: () => Promise<unknown>) => {
      try {
        await withTimeout(work(), 2000, 'timeout');
        return 'ok';
      } catch {
        return 'down';
      }
    };
    const redis = getRedis();
    const checks = {
      mongodb: await check(async () => {
        if (!mongoose.connection.db) throw new Error('not connected');
        await mongoose.connection.db.admin().ping();
      }),
      redis: redis ? await check(() => redis.ping()) : 'not configured',
    };
    const ready = !Object.values(checks).includes('down');
    res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable', checks });
  });

  // Vercel calls this once a day with the secret. Without a secret the address does not exist.
  app.get('/api/cron', async (req, res, next) => {
    if (!env.CRON_SECRET) return next();
    if (!safeEqual(req.headers.authorization ?? '', `Bearer ${env.CRON_SECRET}`))
      return void res.status(401).json({ status: 'unauthorized' });
    await enqueue('sweep', {}, 'sweep');
    if (new Date().getUTCDay() === 1) await enqueue('weekly-insights', {}, 'weekly');
    res.json({ status: 'started' });
  });

  app.use(helmet());
  app.use(cors({ origin: new URL(env.WEB_URL).origin, credentials: true, maxAge: 600 }));

  const spec = buildOpenApi(`${env.WEB_URL}/api/v1`);
  app.get('/api/openapi.json', (_req, res) => void res.json(spec));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: 'Memora API' }));

  app.use('/api/v1', apiLimiter, express.json({ limit: '2mb' }), cookieParser(), apiRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
