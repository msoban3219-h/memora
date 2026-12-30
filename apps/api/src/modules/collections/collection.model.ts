import { Schema, Types, model } from 'mongoose';
import { COLLECTION_COLORS } from '@memora/shared';
import { tenantGuard } from '../../utils/tenant.js';

const caseInsensitive = { locale: 'en', strength: 2 };

export interface CollectionFields {
  userId: Types.ObjectId;
  name: string;
  description: string;
  color: (typeof COLLECTION_COLORS)[number];
  createdAt: Date;
  updatedAt: Date;
}
const schema = new Schema<CollectionFields>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, default: '', maxlength: 300 },
    color: { type: String, enum: COLLECTION_COLORS, default: 'slate' },
  },
  { timestamps: true },
);
schema.index({ userId: 1, name: 1 }, { unique: true, collation: caseInsensitive });
schema.plugin(tenantGuard);
export const Collection = model('Collection', schema);

export interface TagFields {
  userId: Types.ObjectId;
  name: string;
}
const tagSchema = new Schema<TagFields>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, lowercase: true, trim: true, maxlength: 40 },
  },
  { timestamps: true },
);
tagSchema.index({ userId: 1, name: 1 }, { unique: true });
tagSchema.plugin(tenantGuard);
export const Tag = model('Tag', tagSchema);
