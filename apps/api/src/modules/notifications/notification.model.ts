import { Schema, Types, model } from 'mongoose';
import { tenantGuard } from '../../utils/tenant.js';

export interface NotificationFields {
  userId: Types.ObjectId;
  type: 'processing_completed' | 'processing_failed' | 'insight_ready';
  title: string;
  body: string;
  link: string | null;
  memoryId: Types.ObjectId | null;
  readAt: Date | null;
  createdAt: Date;
}
const schema = new Schema<NotificationFields>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, default: '' },
    link: { type: String, default: null },
    memoryId: { type: Schema.Types.ObjectId, default: null },
    readAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
schema.index({ userId: 1, createdAt: -1, _id: -1 });
schema.index({ userId: 1, readAt: 1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 86_400 });
schema.plugin(tenantGuard);
export const Notification = model('Notification', schema);
