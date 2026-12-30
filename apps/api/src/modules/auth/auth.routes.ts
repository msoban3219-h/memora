import { Router, type Request, type RequestHandler, type Response } from 'express';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import {
  authDto,
  forgotPasswordSchema,
  loginDto,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  twoFactorLoginSchema,
  type AuthDto,
} from '@memora/shared';
import { env, isProduction } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { inBackground } from '../../jobs/queue.js';
import { authLimiter, loginLimiter, twoFactorLimiter } from '../../middleware/rateLimit.js';
import { AppError, forbidden, notFound } from '../../utils/errors.js';
import { safeEqual } from '../../utils/crypto.js';
import { canSendMail } from '../../utils/mailer.js';
import { createRoutes } from '../../utils/route.js';
import { toUserDto } from '../users/user.dto.js';
import * as auth from './auth.service.js';

const COOKIE = 'memora_session';
const OAUTH_COOKIE = 'memora_oauth';
const cookieOptions = {
  httpOnly: true,
  secure: isProduction || env.COOKIE_SAMESITE === 'none',
  sameSite: env.COOKIE_SAMESITE,
  path: '/api/v1/auth',
} as const;

export const googleEnabled = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

function setSessionCookie(res: Response, token: string | undefined): void {
  if (token) res.cookie(COOKIE, token, { ...cookieOptions, maxAge: env.REFRESH_TOKEN_DAYS * 86_400_000 });
}

async function respond(res: Response, issued: auth.IssuedSession): Promise<AuthDto> {
  setSessionCookie(res, issued.refreshToken);
  return { accessToken: issued.accessToken, user: await toUserDto(issued.user) };
}

/** CSRF protection for the only endpoints that rely on a cookie. */
const sameOrigin: RequestHandler = (req, _res, next) => {
  const origin = req.headers.origin;
  if (origin && origin !== new URL(env.WEB_URL).origin) throw forbidden('Request origin is not allowed');
  next();
};

const readCookie = (req: Request, name: string) => (req.cookies as Record<string, string | undefined>)[name];
const agent = (req: Request) => req.headers['user-agent'] ?? '';

export const authRouter = Router();
const route = createRoutes(authRouter, 'Auth', '/auth');

route(
  {
    method: 'post',
    path: '/register',
    summary: 'Create an account',
    auth: false,
    body: registerSchema,
    response: authDto,
    status: 201,
    use: [sameOrigin, authLimiter],
  },
  async ({ body, req, res }) => respond(res, await auth.register(body, agent(req))),
);
route(
  {
    method: 'post',
    path: '/login',
    summary: 'Sign in',
    auth: false,
    body: loginSchema,
    response: loginDto,
    use: [sameOrigin, loginLimiter],
  },
  async ({ body, req, res }) => {
    const result = await auth.login(body, agent(req));
    return 'twoFactorChallenge' in result ? result : respond(res, result);
  },
);
route(
  {
    method: 'post',
    path: '/two-factor',
    summary: 'Finish signing in with an authenticator or recovery code',
    auth: false,
    body: twoFactorLoginSchema,
    response: authDto,
    use: [sameOrigin, twoFactorLimiter],
  },
  async ({ body, req, res }) => respond(res, await auth.finishTwoFactor(body, agent(req))),
);
route(
  {
    method: 'post',
    path: '/refresh',
    summary: 'Rotate the session cookie and get a new access token',
    auth: false,
    response: authDto,
    use: [sameOrigin],
  },
  async ({ req, res }) => {
    try {
      return await respond(res, await auth.refresh(readCookie(req, COOKIE)));
    } catch (error) {
      if (error instanceof AppError && error.status === 401) res.clearCookie(COOKIE, cookieOptions);
      throw error;
    }
  },
);
route(
  { method: 'post', path: '/logout', summary: 'End the current session', auth: false, use: [sameOrigin] },
  async ({ req, res }) => {
    await auth.logout(readCookie(req, COOKIE));
    res.clearCookie(COOKIE, cookieOptions);
  },
);
route(
  {
    method: 'post',
    path: '/forgot-password',
    summary: 'Send a password reset email',
    auth: false,
    body: forgotPasswordSchema,
    status: 202,
    use: [authLimiter],
  },
  async ({ body, req }) => {
    // Not awaited: waiting would make registered addresses answer more slowly.
    if (!canSendMail) throw new AppError(503, 'EMAIL_OFF', 'Password reset is not available on this server.');
    inBackground(
      auth
        .forgotPassword(body.email)
        .catch((error: unknown) => (req.log ?? logger).error({ err: error }, 'Reset email failed')),
    );
    return { message: 'If that address has an account, a reset link is on its way.' };
  },
);
route(
  {
    method: 'post',
    path: '/reset-password',
    summary: 'Set a new password with a reset token',
    auth: false,
    body: resetPasswordSchema,
    use: [authLimiter],
  },
  async ({ body }) => auth.resetPassword(body.token, body.password),
);

const google = () => {
  if (!googleEnabled) throw notFound('Google sign-in');
  return new OAuth2Client({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: `${env.WEB_URL}/api/v1/auth/google/callback`,
  });
};
// The callback is a cross-site navigation, so this short-lived cookie must be lax.
const oauthCookie = { ...cookieOptions, sameSite: 'lax' as const };

route(
  {
    method: 'get',
    path: '/google',
    summary: 'Start Google sign-in',
    auth: false,
    produces: 'redirect',
    use: [authLimiter],
  },
  async ({ res }) => {
    const client = google();
    const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
    const state = crypto.randomUUID();
    res.cookie(OAUTH_COOKIE, JSON.stringify({ state, codeVerifier }), { ...oauthCookie, maxAge: 600_000 });
    res.redirect(
      client.generateAuthUrl({
        scope: ['openid', 'email', 'profile'],
        state,
        code_challenge: codeChallenge,
        code_challenge_method: CodeChallengeMethod.S256,
      }),
    );
  },
);
route(
  {
    method: 'get',
    path: '/google/callback',
    summary: 'Finish Google sign-in',
    auth: false,
    produces: 'redirect',
    use: [authLimiter],
  },
  async ({ req, res }) => {
    const client = google();
    const fail = (code: string) => res.redirect(`${env.WEB_URL}/login?error=${encodeURIComponent(code)}`);
    try {
      const saved = JSON.parse(readCookie(req, OAUTH_COOKIE) ?? '{}') as {
        state?: string;
        codeVerifier?: string;
      };
      res.clearCookie(OAUTH_COOKIE, oauthCookie);
      const { state, code } = req.query;
      if (
        typeof state !== 'string' ||
        typeof code !== 'string' ||
        !saved.state ||
        !safeEqual(state, saved.state)
      ) {
        return void fail('google_failed');
      }
      const { tokens } = await client.getToken({ code, codeVerifier: saved.codeVerifier });
      const ticket = await client.verifyIdToken({
        idToken: tokens.id_token ?? '',
        audience: env.GOOGLE_CLIENT_ID,
      });
      const profile = ticket.getPayload();
      if (!profile?.email) return void fail('google_failed');
      const issued = await auth.signInWithGoogle(
        {
          googleId: profile.sub,
          email: profile.email.toLowerCase(),
          emailVerified: profile.email_verified === true,
          name: profile.name ?? '',
        },
        agent(req),
      );
      if ('twoFactorChallenge' in issued) {
        // In the fragment, so it never reaches a server log.
        return void res.redirect(`${env.WEB_URL}/login#challenge=${issued.twoFactorChallenge}`);
      }
      setSessionCookie(res, issued.refreshToken);
      res.redirect(`${env.WEB_URL}/app`);
    } catch (error) {
      req.log?.warn({ err: error }, 'Google sign-in failed');
      fail(error instanceof AppError ? error.code.toLowerCase() : 'google_failed');
    }
  },
);
