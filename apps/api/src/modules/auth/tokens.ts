import { SignJWT, jwtVerify } from 'jose';
import { env } from '../../config/env.js';
import { unauthorized } from '../../utils/errors.js';

const secret = new TextEncoder().encode(env.JWT_SECRET);
const ISSUER = 'memora';
const AUDIENCE = 'memora-api';

export const createAccessToken = (userId: string, sessionId: string) =>
  new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${env.ACCESS_TOKEN_MINUTES}m`)
    .sign(secret);

// A separate audience: a challenge is never accepted as an access token, or the other way round.
const CHALLENGE_AUDIENCE = 'memora-two-factor';
export const createChallenge = (userId: string) =>
  new SignJWT()
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(CHALLENGE_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(secret);

export async function verifyChallenge(token: string): Promise<string> {
  try {
    const { payload } = await jwtVerify(token, secret, {
      issuer: ISSUER,
      audience: CHALLENGE_AUDIENCE,
      algorithms: ['HS256'],
    });
    if (!payload.sub) throw new Error('Missing subject');
    return payload.sub;
  } catch {
    throw unauthorized('This took too long. Please sign in again.', 'CHALLENGE_EXPIRED');
  }
}

export async function verifyAccessToken(token: string): Promise<{ userId: string; sessionId: string }> {
  try {
    const { payload } = await jwtVerify(token, secret, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['HS256'],
    });
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') throw new Error('Missing claims');
    return { userId: payload.sub, sessionId: payload.sid };
  } catch {
    throw unauthorized('Your session has expired', 'TOKEN_INVALID');
  }
}
