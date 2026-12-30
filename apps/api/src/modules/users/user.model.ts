import { Schema, model, type HydratedDocument } from 'mongoose';
import { THEMES } from '@memora/shared';

export interface TwoFactorFields {
  /** Encrypted, because the server must be able to read it to check codes. */
  secret: string;
  /** Null while the user is still setting it up. */
  enabledAt: Date | null;
  /** Time step of the last accepted code, so a code cannot be used twice. */
  lastStep: number;
  recoveryHashes: string[];
}
export interface UserFields {
  email: string;
  name: string;
  passwordHash?: string;
  googleId?: string;
  twoFactor?: TwoFactorFields | null;
  avatarKey: string | null;
  preferences: { theme: (typeof THEMES)[number]; aiModel: string | null };
  /** Null means the user has not allowed AI processing. */
  aiConsentAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export type UserDoc = HydratedDocument<UserFields>;

const schema = new Schema<UserFields>(
  {
    email: { type: String, required: true, lowercase: true, trim: true, unique: true, maxlength: 254 },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    passwordHash: { type: String, select: false },
    googleId: { type: String },
    twoFactor: {
      type: new Schema<TwoFactorFields>(
        {
          secret: { type: String, required: true },
          enabledAt: { type: Date, default: null },
          lastStep: { type: Number, default: 0 },
          recoveryHashes: { type: [String], default: [] },
        },
        { _id: false },
      ),
      select: false,
    },
    avatarKey: { type: String, default: null },
    preferences: {
      theme: { type: String, enum: THEMES, default: 'system' },
      aiModel: { type: String, default: null },
    },
    aiConsentAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
schema.index({ googleId: 1 }, { unique: true, partialFilterExpression: { googleId: { $type: 'string' } } });
export const User = model('User', schema);
