import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import { assertWithinBudget } from '../modules/usage/usage.model.js';
import { User } from '../modules/users/user.model.js';
import { AppError, aiUnavailable } from '../utils/errors.js';
import { getAi, type AiProvider } from './provider.js';

/** The AI provider if this user has opted in and a key is configured, otherwise null. */
export async function aiForUser(userId: string | Types.ObjectId): Promise<AiProvider | null> {
  const ai = getAi();
  if (!ai) return null;
  const allowed = await User.exists({ _id: userId, aiConsentAt: { $ne: null }, deletedAt: null });
  return allowed ? ai : null;
}

/** The same check for features that cannot work without AI. */
export async function requireAi(userId: string): Promise<{ ai: AiProvider; model: string }> {
  const ai = getAi();
  if (!ai) throw aiUnavailable();
  const user = await User.findOne({ _id: userId, deletedAt: null });
  if (!user?.aiConsentAt) {
    throw new AppError(403, 'AI_CONSENT_REQUIRED', 'Turn on AI processing in Settings to use this feature');
  }
  await assertWithinBudget(userId);
  const chosen = user.preferences.aiModel;
  return { ai, model: chosen && env.AI_ALLOWED_MODELS.includes(chosen) ? chosen : env.AI_CHAT_MODEL };
}
