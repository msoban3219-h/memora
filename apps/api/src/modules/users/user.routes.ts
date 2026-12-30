import { Router } from 'express';
import { z } from 'zod';
import {
  aiConsentSchema,
  changePasswordSchema,
  deleteAccountSchema,
  objectId,
  preferencesSchema,
  recoveryCodesDto,
  sessionDto,
  twoFactorCodeSchema,
  twoFactorSetupDto,
  twoFactorSetupSchema,
  updateProfileSchema,
  userDto,
} from '@memora/shared';
import { env } from '../../config/env.js';
import { enqueue } from '../../jobs/queue.js';
import { requireLiveSession } from '../../middleware/auth.js';
import { loginLimiter, twoFactorLimiter, uploadLimiter } from '../../middleware/rateLimit.js';
import { AppError, notFound, unauthorized, unprocessable } from '../../utils/errors.js';
import { createRoutes } from '../../utils/route.js';
import { randomToken } from '../../utils/crypto.js';
import { changePassword, confirmPassword } from '../auth/auth.service.js';
import { Session } from '../auth/session.model.js';
import {
  disableTwoFactor,
  enableTwoFactor,
  replaceRecoveryCodes,
  setupTwoFactor,
} from '../auth/two-factor.service.js';
import { getStorage } from '../files/storage.js';
import { detectFile, uploadSingle } from '../files/upload.js';
import { eraseAiData } from '../memories/purge.service.js';
import { toUserDto } from './user.dto.js';
import { User } from './user.model.js';

export const userRouter = Router();
const route = createRoutes(userRouter, 'Users', '/users');

async function load(userId: string) {
  const user = await User.findOne({ _id: userId, deletedAt: null });
  if (!user) throw unauthorized();
  return user;
}

route({ method: 'get', path: '/me', summary: 'Your profile', response: userDto }, async ({ userId }) =>
  toUserDto(await load(userId)),
);
route(
  { method: 'patch', path: '/me', summary: 'Change your name', body: updateProfileSchema, response: userDto },
  async ({ userId, body }) => {
    const user = await load(userId);
    user.name = body.name;
    await user.save();
    return toUserDto(user);
  },
);
route(
  {
    method: 'put',
    path: '/me/avatar',
    summary: 'Upload a profile picture',
    response: userDto,
    upload: true,
    use: [uploadLimiter, uploadSingle('avatar', 2)],
  },
  async ({ userId, req }) => {
    const user = await load(userId);
    if (!req.file) throw unprocessable('Choose a picture', 'avatar');
    const { type, mimeType } = await detectFile(req.file.buffer, req.file.originalname);
    if (type !== 'image') throw new AppError(415, 'UNSUPPORTED_FILE', 'Use a PNG, JPG or WebP picture');
    const previous = user.avatarKey;
    const key = `users/${userId}/avatar-${randomToken(8)}.${mimeType.split('/')[1]}`;
    await getStorage().put(key, req.file.buffer, mimeType);
    user.avatarKey = key;
    await user.save();
    if (previous) await getStorage().delete(previous);
    return toUserDto(user);
  },
);
route(
  { method: 'delete', path: '/me/avatar', summary: 'Remove your profile picture', response: userDto },
  async ({ userId }) => {
    const user = await load(userId);
    if (user.avatarKey) await getStorage().delete(user.avatarKey);
    user.avatarKey = null;
    await user.save();
    return toUserDto(user);
  },
);
route(
  {
    method: 'post',
    path: '/me/password',
    summary: 'Change your password',
    body: changePasswordSchema,
    use: [requireLiveSession, loginLimiter],
  },
  async ({ userId, sessionId, body }) =>
    changePassword(userId, sessionId, body.currentPassword, body.newPassword),
);
route(
  {
    method: 'post',
    path: '/me/two-factor/setup',
    summary: 'Get a secret for an authenticator app',
    body: twoFactorSetupSchema,
    response: twoFactorSetupDto,
    use: [requireLiveSession, loginLimiter],
  },
  async ({ userId, body, res }) => {
    res.setHeader('Cache-Control', 'no-store');
    return setupTwoFactor(userId, body.currentPassword);
  },
);
route(
  {
    method: 'post',
    path: '/me/two-factor/enable',
    summary: 'Turn on two-factor authentication',
    body: twoFactorCodeSchema,
    response: recoveryCodesDto,
    use: [requireLiveSession, twoFactorLimiter],
  },
  async ({ userId, sessionId, body, res }) => {
    res.setHeader('Cache-Control', 'no-store');
    return enableTwoFactor(userId, sessionId, body.code);
  },
);
route(
  {
    method: 'post',
    path: '/me/two-factor/recovery-codes',
    summary: 'Replace your recovery codes',
    body: twoFactorCodeSchema,
    response: recoveryCodesDto,
    use: [requireLiveSession, twoFactorLimiter],
  },
  async ({ userId, body, res }) => {
    res.setHeader('Cache-Control', 'no-store');
    return replaceRecoveryCodes(userId, body.code);
  },
);
route(
  {
    method: 'post',
    path: '/me/two-factor/disable',
    summary: 'Turn off two-factor authentication',
    body: twoFactorCodeSchema,
    use: [requireLiveSession, twoFactorLimiter],
  },
  async ({ userId, body }) => disableTwoFactor(userId, body.code),
);
route(
  {
    method: 'patch',
    path: '/me/preferences',
    summary: 'Change theme or AI model',
    body: preferencesSchema,
    response: userDto,
  },
  async ({ userId, body }) => {
    const user = await load(userId);
    if (body.aiModel && !env.AI_ALLOWED_MODELS.includes(body.aiModel))
      throw unprocessable('That model is not available', 'aiModel');
    if (body.theme) user.preferences.theme = body.theme;
    if (body.aiModel) user.preferences.aiModel = body.aiModel;
    await user.save();
    return toUserDto(user);
  },
);
route(
  {
    method: 'put',
    path: '/me/ai-consent',
    summary: 'Allow or stop AI processing',
    body: aiConsentSchema,
    response: userDto,
    use: [requireLiveSession],
  },
  async ({ userId, body }) => {
    const user = await load(userId);
    if (body.granted !== Boolean(user.aiConsentAt)) {
      user.aiConsentAt = body.granted ? new Date() : null;
      await user.save();
      if (body.granted) await enqueue('reindex-user', { userId }, userId);
      else await eraseAiData(userId);
    }
    return toUserDto(user);
  },
);
route(
  { method: 'get', path: '/me/sessions', summary: 'Where you are signed in', response: z.array(sessionDto) },
  async ({ userId, sessionId }) => {
    const sessions = await Session.find({ userId, revokedAt: null, expiresAt: { $gt: new Date() } }).sort({
      rotatedAt: -1,
    });
    return sessions.map((session) => ({
      id: session.id as string,
      userAgent: session.userAgent,
      createdAt: session.createdAt.toISOString(),
      lastUsedAt: session.rotatedAt.toISOString(),
      current: session.id === sessionId,
    }));
  },
);
route(
  {
    method: 'delete',
    path: '/me/sessions/:id',
    summary: 'Sign out a session',
    params: z.object({ id: objectId }),
  },
  async ({ userId, params }) => {
    const result = await Session.updateOne(
      { _id: params.id, userId, revokedAt: null },
      { revokedAt: new Date() },
    );
    if (!result.matchedCount) throw notFound('Session');
  },
);
route(
  {
    method: 'delete',
    path: '/me',
    summary: 'Delete your account and all data',
    body: deleteAccountSchema,
    use: [requireLiveSession, loginLimiter],
  },
  async ({ userId, body }) => {
    await confirmPassword(userId, body.password);
    // Renaming the email frees it immediately, even if the background deletion takes a while.
    await User.updateOne(
      { _id: userId },
      { deletedAt: new Date(), email: `deleted-${userId}@invalid.local`, $unset: { googleId: 1 } },
    );
    await Session.updateMany({ userId, revokedAt: null }, { revokedAt: new Date() });
    await enqueue('purge-user', { userId }, userId);
  },
);
