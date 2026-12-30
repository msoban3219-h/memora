import { Schema, Types, model } from 'mongoose';
import { tenantGuard } from '../../utils/tenant.js';

const { ObjectId } = Schema.Types;

export interface ConversationFields {
  userId: Types.ObjectId;
  title: string;
  collectionId: Types.ObjectId | null;
  memoryIds: Types.ObjectId[];
  lastMessageAt: Date;
}
const conversationSchema = new Schema<ConversationFields>(
  {
    userId: { type: ObjectId, required: true },
    title: { type: String, required: true, maxlength: 120 },
    collectionId: { type: ObjectId, default: null },
    memoryIds: { type: [ObjectId], default: [] },
    lastMessageAt: { type: Date, required: true },
  },
  { timestamps: true },
);
conversationSchema.index({ userId: 1, lastMessageAt: -1, _id: -1 });
conversationSchema.plugin(tenantGuard);
export const Conversation = model('Conversation', conversationSchema);

export interface CitationFields {
  label: string;
  memoryId: Types.ObjectId;
  chunkId: Types.ObjectId;
  title: string;
  page: number | null;
  heading: string | null;
  quote: string;
}
export interface MessageFields {
  userId: Types.ObjectId;
  conversationId: Types.ObjectId;
  role: 'user' | 'assistant';
  content: string;
  status: 'complete' | 'stopped' | 'failed';
  grounded: boolean;
  citations: CitationFields[];
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  createdAt: Date;
}
const messageSchema = new Schema<MessageFields>(
  {
    userId: { type: ObjectId, required: true, index: true },
    conversationId: { type: ObjectId, required: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, default: '' },
    status: { type: String, enum: ['complete', 'stopped', 'failed'], default: 'complete' },
    grounded: { type: Boolean, default: false },
    citations: [
      new Schema<CitationFields>(
        {
          label: String,
          memoryId: ObjectId,
          chunkId: ObjectId,
          title: String,
          page: Number,
          heading: String,
          quote: String,
        },
        { _id: false },
      ),
    ],
    model: { type: String, default: null },
    inputTokens: { type: Number, default: 0 },
    outputTokens: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
messageSchema.index({ conversationId: 1, createdAt: 1, _id: 1 });
messageSchema.index({ userId: 1, 'citations.memoryId': 1 });
messageSchema.plugin(tenantGuard);
export const Message = model('Message', messageSchema);
