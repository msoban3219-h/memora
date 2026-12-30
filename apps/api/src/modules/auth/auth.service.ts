import bcrypt from 'bcrypt';
import { Types } from 'mongoose';
import type { LoginInput, RegisterInput } from '@memora/shared';
import { transaction } from '../../config/database.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { randomToken, sha256 } from '../../utils/crypto.js';
import { AppError, badRequest, conflict, unauthorized } from '../../utils/errors.js';
import { sendMail } from '../../utils/mailer.js';
import { User, type UserDoc } from '../users/user.model.js';
import { AuthToken, Session } from './session.model.js';
import { createAccessToken, createChallenge, verifyChallenge } from './tokens.js';
import { useTwoFactorCode } from './two-factor.service.js';

const BCRYPT_COST = env.NODE_ENV === 'test' ? 4 : 12;
/** Two tabs can refresh at the same moment. A just-replaced token is tolerated for this long. */
const ROTATION_GRACE_MS = 10_000;
const RESET_MINUTES = 30;

export const hashPassword = (password: string) => bcrypt.hash(password, BCRYPT_COST);
// Compared when the account does not exist, so response time does not reveal which emails are registered.
const dummyHash = hashPassword(randomToken());

export interface IssuedSession {
  user: UserDoc;
  accessToken: string;
  /** Undefined when the browser already holds a newer cookie. */
  refreshToken?: string;
}

export interface Challenge {
  twoFactorChallenge: string;
}

async function startSession(user: UserDoc, userAgent: string): Promise<IssuedSession> {
  const refreshToken = randomToken(48);
  const session = await Session.create({
    userId: user._id,
    refreshTokenHash: sha256(refreshToken),
    rotatedAt: new Date(),
    userAgent: userAgent.slice(0, 300),
    expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 86_400_000),
  });
  return {
    user,
    refreshToken,
    accessToken: await createAccessToken(user.id as string, session.id as string),
  };
}

/** Continues after a correct password or Google sign-in. Every sign-in path must go through this. */
async function startOrChallenge(user: UserDoc, userAgent: string): Promise<IssuedSession | Challenge> {
  const protectedAccount = await User.exists({
    _id: user._id,
    'twoFactor.enabledAt': { $type: 'date' },
  });
  if (protectedAccount) return { twoFactorChallenge: await createChallenge(user.id as string) };
  return startSession(user, userAgent);
}

export async function finishTwoFactor(
  input: { challenge: string; code: string },
  userAgent: string,
): Promise<IssuedSession> {
  const userId = await verifyChallenge(input.challenge);
  await useTwoFactorCode(userId, input.code);
  const user = await User.findOne({ _id: userId, deletedAt: null });
  if (!user) throw unauthorized();
  return startSession(user, userAgent);
}

export async function register(input: RegisterInput, userAgent: string): Promise<IssuedSession> {
  if (await User.exists({ email: input.email })) {
    throw conflict('An account with this email already exists', 'EMAIL_TAKEN');
  }
  const user = await User.create({
    name: input.name,
    email: input.email,
    passwordHash: await hashPassword(input.password),
  });
  return startSession(user, userAgent);
}

export async function login(input: LoginInput, userAgent: string): Promise<IssuedSession | Challenge> {
  const user = await User.findOne({ email: input.email, deletedAt: null }).select('+passwordHash');
  const matches = await bcrypt.compare(input.password, user?.passwordHash ?? (await dummyHash));
  if (!user?.passwordHash || !matches)
    throw unauthorized('Email or password is incorrect', 'INVALID_CREDENTIALS');
  return startOrChallenge(user, userAgent);
}

export async function refresh(token: string | undefined): Promise<IssuedSession> {
  if (!token) throw unauthorized('Please sign in', 'NO_SESSION');
  const hash = sha256(token);
  const now = new Date();
  const nextToken = randomToken(48);

  // One atomic update: only one of several parallel refreshes can win the rotation.
  const rotated = await Session.findOneAndUpdate(
    { refreshTokenHash: hash, revokedAt: null, expiresAt: { $gt: now } },
    { previousTokenHash: hash, refreshTokenHash: sha256(nextToken), rotatedAt: now },
    { returnDocument: 'after', allTenants: true },
  );
  const session =
    rotated ??
    (await Session.findOne({ previousTokenHash: hash, revokedAt: null, expiresAt: { $gt: now } }).setOptions({
      allTenants: true,
    }));
  if (!session) throw unauthorized('Please sign in', 'NO_SESSION');

  if (!rotated && now.getTime() - session.rotatedAt.getTime() > ROTATION_GRACE_MS) {
    // An old token came back: it was probably copied. End the session for both holders.
    await Session.updateOne({ _id: session._id, userId: session.userId }, { revokedAt: now });
    logger.warn({ sessionId: session.id }, 'Refresh token reuse detected');
    throw unauthorized('Please sign in again', 'SESSION_REVOKED');
  }

  const user = await User.findOne({ _id: session.userId, deletedAt: null });
  if (!user) throw unauthorized('Please sign in', 'NO_SESSION');
  return {
    user,
    accessToken: await createAccessToken(user.id as string, session.id as string),
    ...(rotated ? { refreshToken: nextToken } : {}),
  };
}

export async function logout(token: string | undefined): Promise<void> {
  if (!token) return;
  const hash = sha256(token);
  await Session.updateOne(
    { $or: [{ refreshTokenHash: hash }, { previousTokenHash: hash }] },
    { revokedAt: new Date() },
  ).setOptions({ allTenants: true });
}

/** Never reveals whether the address is registered. */
export async function forgotPassword(email: string): Promise<void> {
  const user = await User.findOne({ email, deletedAt: null });
  if (!user) return;
  const token = randomToken();
  await AuthToken.create({
    userId: user._id,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000),
  });
  // The token sits in the URL fragment, which browsers never send to servers or in Referer headers.
  const link = `${env.WEB_URL}/reset-password#token=${token}`;
  await sendMail({
    to: user.email,
    subject: 'Reset your Memora password',
    text: `Hi ${user.name},\n\nUse this link to choose a new password. It works once and expires in ${RESET_MINUTES} minutes.\n\n${link}\n\nIf you did not ask for this, you can ignore this email.`,
  });
}

export async function resetPassword(token: string, password: string): Promise<void> {
  const passwordHash = await hashPassword(password);
  await transaction(async (session) => {
    const record = await AuthToken.findOneAndUpdate(
      { tokenHash: sha256(token), usedAt: null, expiresAt: { $gt: new Date() } },
      { usedAt: new Date() },
      { session, allTenants: true },
    );
    if (!record) throw badRequest('This reset link is invalid or has expired', 'RESET_INVALID');
    await User.updateOne({ _id: record.userId }, { passwordHash }, { session });
    await AuthToken.updateMany({ userId: record.userId, usedAt: null }, { usedAt: new Date() }, { session });
    await Session.updateMany(
      { userId: record.userId, revokedAt: null },
      { revokedAt: new Date() },
      { session },
    );
  });
}

export async function changePassword(
  userId: string,
  sessionId: string,
  currentPassword: string | undefined,
  newPassword: string,
): Promise<void> {
  await confirmPassword(userId, currentPassword);
  await User.updateOne({ _id: userId }, { passwordHash: await hashPassword(newPassword) });
  await Session.updateMany({ userId, _id: { $ne: sessionId }, revokedAt: null }, { revokedAt: new Date() });
}

/** Accounts created with Google may not have a password to confirm. */
export async function confirmPassword(userId: string, password: string | undefined): Promise<void> {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) throw unauthorized();
  if (user.passwordHash && !(await bcrypt.compare(password ?? '', user.passwordHash))) {
    throw new AppError(422, 'WRONG_PASSWORD', 'The current password is incorrect', [
      { path: 'currentPassword', message: 'Incorrect password' },
    ]);
  }
}

export async function signInWithGoogle(
  profile: { googleId: string; email: string; emailVerified: boolean; name: string },
  userAgent: string,
): Promise<IssuedSession | Challenge> {
  const linked = await User.findOne({ googleId: profile.googleId, deletedAt: null });
  if (linked) return startOrChallenge(linked, userAgent);
  if (!profile.emailVerified) throw forbiddenGoogle('unverified');
  // Linking automatically would let someone who pre-registered this email keep password access to it.
  if (await User.exists({ email: profile.email })) throw forbiddenGoogle('email_exists');
  const user = await User.create({
    _id: new Types.ObjectId(),
    email: profile.email,
    googleId: profile.googleId,
    name: profile.name.slice(0, 80) || 'New user',
  });
  return startSession(user, userAgent);
}

const forbiddenGoogle = (code: string) => new AppError(403, `GOOGLE_${code.toUpperCase()}`, code);
