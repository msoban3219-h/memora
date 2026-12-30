import { APP_NAME } from '@memora/shared';
import { env } from '../../config/env.js';
import { decrypt, encrypt, sign } from '../../utils/crypto.js';
import { AppError, conflict, unauthorized } from '../../utils/errors.js';
import { User } from '../users/user.model.js';
import { confirmPassword } from './auth.service.js';
import { Session } from './session.model.js';
import { matchStep, otpUri, randomBase32 } from './totp.js';

const RECOVERY_CODES = 10;
const wrongCode = () =>
  new AppError(422, 'WRONG_CODE', 'That code is not correct', [
    { path: 'code', message: 'That code is not correct. Codes change every 30 seconds and work once.' },
  ]);

// Only keyed hashes are stored, so a copy of the database does not reveal the codes.
const hashRecovery = (userId: string, code: string) => sign(`recovery:${userId}:${code}`, env.ENCRYPTION_KEY);
function newRecoveryCodes(userId: string) {
  const codes = Array.from({ length: RECOVERY_CODES }, () => randomBase32(10));
  return {
    recoveryCodes: codes.map((code) => `${code.slice(0, 5)}-${code.slice(5)}`),
    recoveryHashes: codes.map((code) => hashRecovery(userId, code)),
  };
}

const loadTwoFactor = async (userId: string) =>
  (await User.findOne({ _id: userId, deletedAt: null }).select('+twoFactor'))?.twoFactor ?? null;

/** Creates a secret that does nothing until it is confirmed with a code. */
export async function setupTwoFactor(userId: string, currentPassword: string | undefined) {
  await confirmPassword(userId, currentPassword);
  const secret = randomBase32(32);
  const user = await User.findOneAndUpdate(
    { _id: userId, 'twoFactor.enabledAt': null },
    { twoFactor: { secret: encrypt(secret, userId), enabledAt: null, lastStep: 0, recoveryHashes: [] } },
  );
  if (!user) throw conflict('Two-factor authentication is already on', 'TWO_FACTOR_ON');
  return { secret, uri: otpUri(secret, user.email, APP_NAME) };
}

export async function enableTwoFactor(userId: string, sessionId: string, code: string) {
  const pending = await loadTwoFactor(userId);
  if (!pending || pending.enabledAt) throw conflict('Start the setup again', 'TWO_FACTOR_NOT_PENDING');
  const step = matchStep(decrypt(pending.secret, userId), code.replace(/\s/g, ''));
  if (step === null) throw wrongCode();
  const { recoveryCodes, recoveryHashes } = newRecoveryCodes(userId);
  const result = await User.updateOne(
    { _id: userId, 'twoFactor.secret': pending.secret, 'twoFactor.enabledAt': null },
    {
      'twoFactor.enabledAt': new Date(),
      'twoFactor.lastStep': step,
      'twoFactor.recoveryHashes': recoveryHashes,
    },
  );
  if (!result.modifiedCount) throw conflict('Start the setup again', 'TWO_FACTOR_NOT_PENDING');
  // Other devices signed in with only a password.
  await Session.updateMany({ userId, _id: { $ne: sessionId }, revokedAt: null }, { revokedAt: new Date() });
  return { recoveryCodes };
}

/** Accepts a code exactly once. The conditions are part of the update, so parallel requests cannot share it. */
export async function useTwoFactorCode(userId: string, input: string): Promise<void> {
  const twoFactor = await loadTwoFactor(userId);
  if (!twoFactor?.enabledAt) throw unauthorized('Please sign in again', 'TWO_FACTOR_OFF');
  const code = input.replace(/[\s-]/g, '').toUpperCase();
  const step = /^\d{6}$/.test(code) ? matchStep(decrypt(twoFactor.secret, userId), code) : null;
  const recovery = hashRecovery(userId, code);
  const result =
    step === null
      ? await User.updateOne(
          { _id: userId, 'twoFactor.recoveryHashes': recovery },
          { $pull: { 'twoFactor.recoveryHashes': recovery } },
        )
      : await User.updateOne(
          { _id: userId, 'twoFactor.lastStep': { $lt: step } },
          { 'twoFactor.lastStep': step },
        );
  if (!result.modifiedCount) throw wrongCode();
}

export async function disableTwoFactor(userId: string, code: string): Promise<void> {
  await useTwoFactorCode(userId, code);
  await User.updateOne({ _id: userId }, { $unset: { twoFactor: 1 } });
}

export async function replaceRecoveryCodes(userId: string, code: string) {
  await useTwoFactorCode(userId, code);
  const { recoveryCodes, recoveryHashes } = newRecoveryCodes(userId);
  await User.updateOne({ _id: userId }, { 'twoFactor.recoveryHashes': recoveryHashes });
  return { recoveryCodes };
}
