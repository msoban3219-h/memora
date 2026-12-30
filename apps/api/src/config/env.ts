import { existsSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

// Load the nearest .env (apps/api or the repository root). Real environment variables win.
if (process.env.NODE_ENV !== 'test') {
  for (const file of [path.resolve('.env'), path.resolve('../../.env')]) {
    if (existsSync(file)) {
      process.loadEnvFile(file);
      break;
    }
  }
}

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
    WEB_URL: z.url().default('http://localhost:5173'),
    API_URL: z.url().default('http://localhost:4000'),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),

    MONGODB_URI: z.string().min(1),
    REDIS_URL: optional,
    RUN_WORKER: flag(false),

    JWT_SECRET: z.string().min(32, 'Use at least 32 random characters'),
    FILE_URL_SECRET: z.string().min(32, 'Use at least 32 random characters'),
    ENCRYPTION_KEY: z.string().min(32, 'Use at least 32 random characters'),
    ACCESS_TOKEN_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
    REFRESH_TOKEN_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    COOKIE_SAMESITE: z.enum(['strict', 'lax', 'none']).default('lax'),
    GOOGLE_CLIENT_ID: optional,
    GOOGLE_CLIENT_SECRET: optional,

    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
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

    MAX_UPLOAD_MB: z.coerce.number().min(1).max(100).default(20),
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
    if (env.NODE_ENV === 'production') {
      need('REDIS_URL', 'Required in production: jobs and rate limits must be shared between processes');
      need('SMTP_URL', 'Required in production to send password reset emails');
      if (env.JWT_SECRET === env.FILE_URL_SECRET) {
        ctx.addIssue({ code: 'custom', path: ['FILE_URL_SECRET'], message: 'Must differ from JWT_SECRET' });
      }
    }
    if (env.COOKIE_SAMESITE === 'none' && !env.API_URL.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', path: ['COOKIE_SAMESITE'], message: 'none requires an https API_URL' });
    }
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const problems = parsed.error.issues
    .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  throw new Error(`Invalid environment. See .env.example.\n${problems}`);
}

export const env = parsed.data;
export const isProduction = env.NODE_ENV === 'production';
export const EMBEDDING_DIMENSIONS = 768;
