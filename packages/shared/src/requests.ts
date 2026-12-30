import { z } from 'zod';
import { COLLECTION_COLORS, MEMORY_TYPES, SEARCH_MODES, SORTS, THEMES } from './constants.js';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const queryFlag = z.enum(['true', 'false']).transform((value) => value === 'true');

// bcrypt ignores everything after 72 bytes, so longer passwords are rejected instead of silently cut.
const password = z
  .string()
  .min(10, 'Use at least 10 characters')
  .refine((value) => new TextEncoder().encode(value).length <= 72, 'Use at most 72 bytes');
const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address').max(254));
const name = z.string().trim().min(1, 'Enter your name').max(80);

/* Auth */
export const registerSchema = z.object({ name, email, password });
export const loginSchema = z.object({ email, password: z.string().min(1, 'Enter your password').max(200) });
/** Six digits from an authenticator app, or a recovery code. */
const twoFactorCode = z.string().trim().min(6, 'Enter the code').max(20);
export const twoFactorLoginSchema = z.object({ challenge: z.string().max(1000), code: twoFactorCode });
export const twoFactorSetupSchema = z.object({ currentPassword: z.string().max(200).optional() });
export const twoFactorCodeSchema = z.object({ code: twoFactorCode });
export const forgotPasswordSchema = z.object({ email });
export const resetPasswordSchema = z.object({ token: z.string().min(20).max(200), password });

/* Users */
export const updateProfileSchema = z.object({ name });
export const changePasswordSchema = z.object({
  currentPassword: z.string().max(200).optional(),
  newPassword: password,
});
export const preferencesSchema = z.object({
  theme: z.enum(THEMES).optional(),
  aiModel: z.string().max(80).optional(),
});
export const aiConsentSchema = z.object({ granted: z.boolean() });
export const deleteAccountSchema = z.object({
  password: z.string().max(200).optional(),
  confirm: z.literal('DELETE', 'Type DELETE to confirm'),
});

/* Memories */
const title = z.string().trim().min(1, 'Enter a title').max(200);
const description = z.string().trim().max(1000);
const category = z.string().trim().max(60);
export const MAX_CONTENT_CHARS = 500_000;
const content = z.string().max(MAX_CONTENT_CHARS);
const tags = z
  .array(z.string().trim().min(1).max(40))
  .max(20, 'Use at most 20 tags')
  .transform((list) => [...new Set(list.map((tag) => tag.toLowerCase()))]);
const collectionIds = z.array(objectId).max(50);

const createBase = z.object({
  description: description.default(''),
  category: category.default(''),
  tags: tags.default([]),
  collectionIds: collectionIds.default([]),
});
export const createMemorySchema = z.discriminatedUnion('type', [
  createBase.extend({
    type: z.enum(['note', 'text']),
    title,
    content: content.min(1, 'Write something first'),
  }),
  createBase.extend({
    type: z.literal('url'),
    title: title.optional(),
    sourceUrl: z.url({ protocol: /^https?$/, error: 'Enter a full http(s) address' }).max(2048),
  }),
]);
export const uploadMemorySchema = z.object({
  title: title.optional(),
  description: description.optional(),
  category: category.optional(),
});
export const updateMemorySchema = z
  .object({ title, description, category, content: content.min(1), tags, collectionIds })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');
export const flagSchema = z.object({ value: z.boolean() });

const dateFilter = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
const memoryFilters = z.object({
  type: z.enum(MEMORY_TYPES).optional(),
  category: category.min(1).optional(),
  from: dateFilter.optional(),
  to: dateFilter.optional(),
});
export const listMemoriesSchema = memoryFilters.extend({
  tag: z.string().trim().toLowerCase().max(40).optional(),
  collectionId: objectId.optional(),
  favorite: queryFlag.optional(),
  archived: queryFlag.default(false),
  sort: z.enum(SORTS).default('recent'),
  cursor: z.string().max(600).optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});
export const pageSchema = z.object({
  cursor: z.string().max(600).optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});
export const exportSchema = z.object({ format: z.enum(['markdown', 'json']).default('markdown') });
export const applySuggestionsSchema = z.object({
  category: category.optional(),
  tags: tags.optional(),
  useSummaryAsDescription: z.boolean().default(false),
});

/* Search */
export const searchSchema = memoryFilters.extend({
  q: z.string().trim().min(1).max(500),
  mode: z.enum(SEARCH_MODES).default('hybrid'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const suggestSchema = z.object({ q: z.string().trim().min(1).max(100) });

/* Collections and tags */
export const collectionSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(60),
  description: z.string().trim().max(300).default(''),
  color: z.enum(COLLECTION_COLORS).default('slate'),
});
export const updateCollectionSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  description: z.string().trim().max(300).optional(),
  color: z.enum(COLLECTION_COLORS).optional(),
});
export const memoryIdsSchema = z.object({ memoryIds: z.array(objectId).min(1).max(100) });
export const renameTagSchema = z.object({ name: z.string().trim().toLowerCase().min(1).max(40) });

/* Assistant */
export const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  collectionId: objectId.optional(),
  memoryIds: z.array(objectId).max(10).optional(),
});
export const renameConversationSchema = z.object({ title: z.string().trim().min(1).max(120) });
export const askSchema = z.object({ question: z.string().trim().min(1, 'Ask a question').max(2000) });

/* Sharing */
export const createShareSchema = z.object({
  expiresInDays: z.number().int().min(1).max(365).nullable().default(30),
  includeFile: z.boolean().default(false),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateMemoryInput = z.infer<typeof createMemorySchema>;
export type UpdateMemoryInput = z.infer<typeof updateMemorySchema>;
export type ListMemoriesInput = z.infer<typeof listMemoriesSchema>;
export type SearchInput = z.infer<typeof searchSchema>;
export type CollectionInput = z.infer<typeof collectionSchema>;
export type ApplySuggestionsInput = z.infer<typeof applySuggestionsSchema>;
export type CreateShareInput = z.infer<typeof createShareSchema>;
export type CreateConversationInput = z.infer<typeof createConversationSchema>;
