import { waitUntil } from '@vercel/functions';
import type { NextApiRequest, NextApiResponse } from 'next';

// Express reads the body and sends the response. 300 seconds is the most Vercel's free plan allows.
export const config = {
  api: { bodyParser: false, externalResolver: true, responseLimit: false },
  maxDuration: 300,
};

/** Serves every /api address with the Express app from apps/api. */
export default async function handler(req: NextApiRequest, res: NextApiResponse): Promise<void> {
  // Next.js adds helpers with the same names as Express, which would replace them. Express needs its own.
  for (const name of ['query', 'cookies', 'body', 'preview', 'previewData', 'draftMode'])
    Reflect.deleteProperty(req, name);
  for (const name of ['status', 'send', 'json', 'redirect']) Reflect.deleteProperty(res, name);
  // Loaded on the first request, because the settings do not exist yet while the site is being built.
  try {
    const { handleRequest } = await import('@memora/api/handler');
    await handleRequest(req, res, waitUntil);
  } catch (error) {
    console.error(error);
    if (res.headersSent) return void res.destroy();
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: { code: 'NOT_CONFIGURED', message: explain(error) } }));
  }
}

/** Says what the owner must correct. Other messages stay in the log, because they can contain private details. */
function explain(error: unknown): string {
  const { settings, code, name, message } = error as Error & { settings?: string[]; code?: string };
  if (settings) return `Memora is not set up yet. Missing or invalid settings: ${settings.join(', ')}.`;
  const file = /Cannot find (?:package|module) '([^']+)'/.exec(message)?.[1];
  return `Memora could not start (${[code ?? name, file].filter(Boolean).join(' ')}).`;
}
