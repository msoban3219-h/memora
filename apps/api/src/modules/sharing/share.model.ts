import { Schema, Types, model } from 'mongoose';
import { tenantGuard } from '../../utils/tenant.js';

export interface ShareFields {
  userId: Types.ObjectId;
  memoryId: Types.ObjectId;
  tokenHash: string;
  includeFile: boolean;
  expiresAt: Date | null;
  revokedAt: Date | null;
  viewCount: number;
  createdAt: Date;
}
const schema = new Schema<ShareFields>(
  {
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    memoryId: { type: Schema.Types.ObjectId, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    includeFile: { type: Boolean, default: false },
    expiresAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    viewCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);
schema.plugin(tenantGuard);
export const SharedMemory = model('SharedMemory', schema);
