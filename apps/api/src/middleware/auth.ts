import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { verifyAccessToken } from '../modules/auth/tokens.js';
import { Session } from '../modules/auth/session.model.js';
import { unauthorized } from '../utils/errors.js';

declare module 'express-serve-static-core' {
  interface Request {
    auth?: { userId: string; sessionId: string };
  }
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw unauthorized('Please sign in', 'NO_TOKEN');
  req.auth = await verifyAccessToken(header.slice(7));
  next();
}

/** For sensitive actions: also confirms that the session has not been revoked since the token was issued. */
export const requireLiveSession: RequestHandler = async (req, _res, next) => {
  const live = await Session.exists({
    _id: req.auth?.sessionId,
    userId: req.auth?.userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  });
  if (!live) throw unauthorized();
  next();
};
