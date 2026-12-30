import type { UserDto } from '@memora/shared';
import { getStorage } from '../files/storage.js';
import { User, type UserDoc } from './user.model.js';

export async function toUserDto(user: UserDoc): Promise<UserDto> {
  // These fields are excluded from normal queries, so only their presence is checked here.
  const [hasPassword, twoFactorEnabled] = await Promise.all([
    User.exists({ _id: user._id, passwordHash: { $type: 'string' } }),
    User.exists({ _id: user._id, 'twoFactor.enabledAt': { $type: 'date' } }),
  ]);
  return {
    id: user.id as string,
    name: user.name,
    email: user.email,
    avatarUrl: user.avatarKey
      ? await getStorage().signedUrl(user.avatarKey, {
          contentType: `image/${user.avatarKey.split('.').pop()}`,
        })
      : null,
    hasPassword: Boolean(hasPassword),
    twoFactorEnabled: Boolean(twoFactorEnabled),
    aiConsent: Boolean(user.aiConsentAt),
    preferences: { theme: user.preferences.theme, aiModel: user.preferences.aiModel },
    createdAt: user.createdAt.toISOString(),
  };
}
