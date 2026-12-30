import { Schema, Types, model } from 'mongoose';
import { tenantGuard } from '../../utils/tenant.js';

export interface InsightFields {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  periodStart: Date;
  periodEnd: Date;
  summary: string;
  themes: { name: string; detail: string }[];
  suggestions: string[];
  sourceMemoryIds: Types.ObjectId[];
  createdAt: Date;
}
const schema = new Schema<InsightFields>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    summary: { type: String, required: true },
    themes: [new Schema({ name: String, detail: String }, { _id: false })],
    suggestions: [String],
    sourceMemoryIds: [Schema.Types.ObjectId],
  },
  { timestamps: true },
);
schema.index({ userId: 1, periodStart: -1 }, { unique: true });
schema.plugin(tenantGuard);
export const Insight = model('Insight', schema);
