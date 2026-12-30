import { existsSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

// Load the nearest .env (apps/api or the repository root). Real environment variables win.
if (process.env.NODE_ENV !== 'test') {
  for (const file of [
    path.resolve(/* turbopackIgnore: true */ '.env'),
    path.resolve(/* turbopackIgnore: true */ '../../.env'),
  ]) {
    if (existsSync(/* turbopackIgnore: true */ file)) {
      process.loadEnvFile(/* turbopackIgnore: true */ file);
      break;
    }
  }
}

// Vercel sets these itself, so a deployment there needs fewer settings.
const onVercel = process.env.VERCEL === '1';
const vercelUrl =
  process.env.VERCEL_ENV === 'production'
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL
    : process.env.VERCEL_URL;
/** Vercel refuses requests over 4.5 MB. */
const VERCEL_UPLOAD_MB = 4;

const optional = z
  .string()
  .trim()
  .transform((value) => value || undefined)
  .optional();
const flag = (fallback: boolean) =>
  z
    .enum(['true', 'false'])
    .default(fallback ? 'true' : 'false')
    .transform((value) => value === 'true');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).default('info'),
    WEB_URL: z.url().default(vercelUrl ? `https://${vercelUrl}` : 'http://localhost:5173'),
    TRUST_PROXY: z.coerce
      .number()
      .int()
      .min(0)
      .default(onVercel ? 1 : 0),

    MONGODB_URI: z.string().min(1),
    REDIS_URL: optional,
    CRON_SECRET: optional,

    JWT_SECRET: z.string().min(32, 'Use at least 32 random characters'),
    FILE_URL_SECRET: z.string().min(32, 'Use at least 32 random characters'),
    ENCRYPTION_KEY: z.string().min(32, 'Use at least 32 random characters'),
    ACCESS_TOKEN_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
    REFRESH_TOKEN_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    COOKIE_SAMESITE: z.enum(['strict', 'lax', 'none']).default('lax'),
    GOOGLE_CLIENT_ID: optional,
    GOOGLE_CLIENT_SECRET: optional,

    STORAGE_DRIVER: z.enum(['local', 'database', 's3']).default(onVercel ? 'database' : 'local'),
    LOCAL_STORAGE_DIR: z.string().default('../../.data/files'),
    S3_ENDPOINT: optional,
    S3_REGION: z.string().default('auto'),
    S3_BUCKET: optional,
    S3_ACCESS_KEY_ID: optional,
    S3_SECRET_ACCESS_KEY: optional,
    S3_FORCE_PATH_STYLE: flag(false),

    SMTP_URL: optional,
    MAIL_FROM: z.string().default('Memora <no-reply@localhost>'),

    SEARCH_DRIVER: z.enum(['local', 'atlas']).default('local'),
    GEMINI_API_KEY: optional,
    AI_CHAT_MODEL: z.string().default('gemini-helium'),
    AI_FAST_MODEL: z.string().default('gemini-3.5-flash-lite'),
    AI_ALLOWED_MODELS: z
      .string()
      .default('gemini-helium,gemini-3.5-flash-lite')
      .transform((value) =>
        value
          .split(',')
          .map((model) => model.trim())
          .filter(Boolean),
      ),
    AI_EMBEDDING_MODEL: z.string().default('gemini-embedding-2'),
    AI_DAILY_TOKEN_LIMIT: z.coerce.number().int().min(0).default(300_000),
    RAG_MIN_SIMILARITY: z.coerce.number().min(0).max(1).default(0.45),

    MAX_UPLOAD_MB: z.coerce
      .number()
      .min(1)
      .max(100)
      .default(20)
      .transform((value) => (onVercel ? Math.min(value, VERCEL_UPLOAD_MB) : value)),
    MAX_PDF_PAGES: z.coerce.number().int().min(1).default(300),
    MAX_OCR_PAGES: z.coerce.number().int().min(0).default(40),
  })
  .superRefine((env, ctx) => {
    const need = (key: keyof typeof env, reason: string) => {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: reason });
    };
    if (env.STORAGE_DRIVER === 's3') {
      for (const key of ['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const) {
        need(key, 'Required when STORAGE_DRIVER=s3');
      }
    }
    if (onVercel && env.STORAGE_DRIVER === 'local')
      ctx.addIssue({
        code: 'custom',
        path: ['STORAGE_DRIVER'],
        message: 'Vercel has no permanent disk. Use database or s3',
      });
    if (env.NODE_ENV === 'production') {
      if (env.JWT_SECRET === env.FILE_URL_SECRET) {
        ctx.addIssue({ code: 'custom', path: ['FILE_URL_SECRET'], message: 'Must differ from JWT_SECRET' });
      }
    }
    if (env.COOKIE_SAMESITE === 'none' && !env.WEB_URL.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', path: ['COOKIE_SAMESITE'], message: 'none requires an https WEB_URL' });
    }
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const problems = parsed.error.issues
    .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  // Only the names, never the values, so that a host can say what to correct.
  const settings = [...new Set(parsed.error.issues.map((issue) => issue.path.join('.')))];
  throw Object.assign(new Error(`Invalid environment. See .env.example.\n${problems}`), { settings });
}

export const env = parsed.data;
export const isProduction = env.NODE_ENV === 'production';
export const EMBEDDING_DIMENSIONS = 768;
