import { Schema, Types, model } from 'mongoose';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { tenantGuard } from '../../utils/tenant.js';
import { dayKey } from '../../utils/text.js';

export type AiOperation = 'chat' | 'planning' | 'embedding' | 'ocr' | 'suggestions' | 'insights';
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}
export interface UsageFields extends TokenUsage {
  userId: Types.ObjectId;
  day: string;
  operation: AiOperation;
  model: string;
  requests: number;
}
const schema = new Schema<UsageFields>({
  userId: { type: Schema.Types.ObjectId, required: true },
  day: { type: String, required: true },
  operation: { type: String, required: true },
  model: { type: String, required: true },
  inputTokens: { type: Number, default: 0 },
  outputTokens: { type: Number, default: 0 },
  requests: { type: Number, default: 0 },
});
schema.index({ userId: 1, day: -1, operation: 1, model: 1 }, { unique: true });
schema.plugin(tenantGuard);
export const UsageRecord = model('UsageRecord', schema);

export async function recordUsage(
  userId: string | Types.ObjectId,
  operation: AiOperation,
  modelName: string,
  usage: TokenUsage,
): Promise<void> {
  await UsageRecord.updateOne(
    { userId, day: dayKey(), operation, model: modelName },
    { $inc: { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, requests: 1 } },
    { upsert: true },
  );
}

export async function tokensToday(userId: string | Types.ObjectId): Promise<number> {
  const rows = await UsageRecord.find({ userId, day: dayKey() }).lean();
  return rows.reduce((sum, row) => sum + row.inputTokens + row.outputTokens, 0);
}

export async function assertWithinBudget(userId: string | Types.ObjectId): Promise<void> {
  if (env.AI_DAILY_TOKEN_LIMIT > 0 && (await tokensToday(userId)) >= env.AI_DAILY_TOKEN_LIMIT) {
    throw new AppError(
      429,
      'AI_BUDGET_REACHED',
      'You have reached today’s AI limit. It resets at midnight UTC.',
    );
  }
}
