import { z } from 'zod';
import { COLLECTION_COLORS, MEMORY_STATUSES, MEMORY_TYPES, THEMES } from './constants.js';

const id = z.string();
const date = z.string();

export const userDto = z.object({
  id,
  name: z.string(),
  email: z.string(),
  avatarUrl: z.string().nullable(),
  hasPassword: z.boolean(),
  twoFactorEnabled: z.boolean(),
  aiConsent: z.boolean(),
  preferences: z.object({ theme: z.enum(THEMES), aiModel: z.string().nullable() }),
  createdAt: date,
});
export const authDto = z.object({ accessToken: z.string(), user: userDto });
/** With two-factor on, a correct password only returns a short-lived challenge. */
export const loginDto = z.union([authDto, z.object({ twoFactorChallenge: z.string() })]);
export const twoFactorSetupDto = z.object({ secret: z.string(), uri: z.string() });
export const recoveryCodesDto = z.object({ recoveryCodes: z.array(z.string()) });
export const sessionDto = z.object({
  id,
  userAgent: z.string(),
  createdAt: date,
  lastUsedAt: date,
  current: z.boolean(),
});
export const publicConfigDto = z.object({
  googleSignIn: z.boolean(),
  aiAvailable: z.boolean(),
  passwordReset: z.boolean(),
  maxUploadMb: z.number(),
});

export const memoryListItemDto = z.object({
  id,
  type: z.enum(MEMORY_TYPES),
  title: z.string(),
  description: z.string(),
  excerpt: z.string(),
  category: z.string(),
  tags: z.array(z.string()),
  collectionIds: z.array(id),
  status: z.enum(MEMORY_STATUSES),
  processingError: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  siteName: z.string().nullable(),
  isFavorite: z.boolean(),
  isArchived: z.boolean(),
  deletedAt: date.nullable(),
  createdAt: date,
  updatedAt: date,
});
export const memoryDetailDto = memoryListItemDto.extend({
  content: z.string(),
  contentTruncated: z.boolean(),
  file: z
    .object({
      name: z.string(),
      mimeType: z.string(),
      sizeBytes: z.number(),
      pageCount: z.number().nullable(),
    })
    .nullable(),
  ai: z
    .object({
      summary: z.string(),
      category: z.string(),
      tags: z.array(z.string()),
      keywords: z.array(z.string()),
    })
    .nullable(),
  semanticReady: z.boolean(),
  duplicateOf: z.object({ id, title: z.string() }).nullable(),
});
export const memoryStatusDto = z.object({
  id,
  status: z.enum(MEMORY_STATUSES),
  processingError: z.string().nullable(),
});
export const relatedDto = z.object({
  id,
  title: z.string(),
  type: z.enum(MEMORY_TYPES),
  excerpt: z.string(),
  similarity: z.number(),
});
export const versionDto = z.object({
  id,
  version: z.number(),
  title: z.string(),
  description: z.string(),
  content: z.string(),
  tags: z.array(z.string()),
  createdAt: date,
});
export const duplicateGroupDto = z.object({
  kind: z.enum(['exact', 'similar']),
  similarity: z.number(),
  memories: z.array(z.object({ id, title: z.string(), type: z.enum(MEMORY_TYPES), createdAt: date })),
});
export const signedUrlDto = z.object({ url: z.string(), expiresInSeconds: z.number() });

export const collectionDto = z.object({
  id,
  name: z.string(),
  description: z.string(),
  color: z.enum(COLLECTION_COLORS),
  memoryCount: z.number(),
  createdAt: date,
  updatedAt: date,
});
export const collectionDetailDto = collectionDto.extend({
  stats: z.object({
    byType: z.array(z.object({ type: z.enum(MEMORY_TYPES), count: z.number() })),
    topTags: z.array(z.object({ tag: z.string(), count: z.number() })),
    lastAddedAt: date.nullable(),
  }),
});
export const tagDto = z.object({ id, name: z.string(), count: z.number() });

export const searchHitDto = z.object({
  memory: memoryListItemDto,
  passage: z
    .object({ text: z.string(), page: z.number().nullable(), heading: z.string().nullable() })
    .nullable(),
  matchedBy: z.array(z.enum(['meaning', 'keyword', 'title'])),
});
export const searchResultDto = z.object({
  mode: z.string(),
  semanticUsed: z.boolean(),
  notice: z.string().nullable(),
  hits: z.array(searchHitDto),
});
export const suggestionDto = z.object({
  kind: z.enum(['memory', 'tag']),
  label: z.string(),
  id: z.string().nullable(),
});

export const citationDto = z.object({
  label: z.string(),
  memoryId: id,
  title: z.string(),
  page: z.number().nullable(),
  heading: z.string().nullable(),
  quote: z.string(),
});
export const messageDto = z.object({
  id,
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  status: z.enum(['complete', 'stopped', 'failed']),
  grounded: z.boolean(),
  citations: z.array(citationDto),
  createdAt: date,
});
export const conversationDto = z.object({
  id,
  title: z.string(),
  collectionId: id.nullable(),
  memoryIds: z.array(id),
  lastMessageAt: date,
});

export const insightDto = z.object({
  id,
  periodStart: date,
  periodEnd: date,
  summary: z.string(),
  themes: z.array(z.object({ name: z.string(), detail: z.string() })),
  suggestions: z.array(z.string()),
  sourceCount: z.number(),
  createdAt: date,
});
export const insightsDto = z.object({
  topics: z.array(z.object({ name: z.string(), count: z.number() })),
  recentSubjects: z.array(z.object({ name: z.string(), count: z.number() })),
  reports: z.array(insightDto),
});
export const dashboardDto = z.object({
  totals: z.object({
    memories: z.number(),
    thisWeek: z.number(),
    favorites: z.number(),
    collections: z.number(),
  }),
  recent: z.array(memoryListItemDto),
  documents: z.array(memoryListItemDto),
  frequent: z.array(memoryListItemDto),
  categories: z.array(z.object({ name: z.string(), count: z.number() })),
  daily: z.array(z.object({ day: z.string(), count: z.number() })),
  latestInsight: insightDto.nullable(),
});
export const activityDto = z.object({
  id,
  kind: z.enum(['memory_added', 'memory_edited', 'conversation']),
  title: z.string(),
  link: z.string(),
  at: date,
});
export const notificationDto = z.object({
  id,
  type: z.enum(['processing_completed', 'processing_failed', 'insight_ready']),
  title: z.string(),
  body: z.string(),
  link: z.string().nullable(),
  read: z.boolean(),
  createdAt: date,
});
export const notificationsDto = z.object({ unread: z.number(), items: z.array(notificationDto) });

export const shareDto = z.object({
  id,
  createdAt: date,
  expiresAt: date.nullable(),
  revokedAt: date.nullable(),
  includeFile: z.boolean(),
  viewCount: z.number(),
});
export const createdShareDto = shareDto.extend({ url: z.string() });
export const publicShareDto = z.object({
  title: z.string(),
  description: z.string(),
  type: z.enum(MEMORY_TYPES),
  content: z.string(),
  tags: z.array(z.string()),
  sourceUrl: z.string().nullable(),
  fileUrl: z.string().nullable(),
  updatedAt: date,
});

export const usageDto = z.object({
  storage: z.object({ files: z.number(), fileBytes: z.number(), textChars: z.number(), chunks: z.number() }),
  today: z.object({ tokens: z.number(), limit: z.number() }),
  daily: z.array(z.object({ day: z.string(), inputTokens: z.number(), outputTokens: z.number() })),
  byOperation: z.array(z.object({ operation: z.string(), tokens: z.number(), requests: z.number() })),
});
export const modelsDto = z.object({
  available: z.boolean(),
  defaultModel: z.string(),
  models: z.array(z.string()),
});

export type UserDto = z.infer<typeof userDto>;
export type AuthDto = z.infer<typeof authDto>;
export type LoginDto = z.infer<typeof loginDto>;
export type TwoFactorSetupDto = z.infer<typeof twoFactorSetupDto>;
export type RecoveryCodesDto = z.infer<typeof recoveryCodesDto>;
export type SessionDto = z.infer<typeof sessionDto>;
export type PublicConfigDto = z.infer<typeof publicConfigDto>;
export type MemoryListItemDto = z.infer<typeof memoryListItemDto>;
export type MemoryDetailDto = z.infer<typeof memoryDetailDto>;
export type RelatedDto = z.infer<typeof relatedDto>;
export type VersionDto = z.infer<typeof versionDto>;
export type DuplicateGroupDto = z.infer<typeof duplicateGroupDto>;
export type CollectionDto = z.infer<typeof collectionDto>;
export type CollectionDetailDto = z.infer<typeof collectionDetailDto>;
export type TagDto = z.infer<typeof tagDto>;
export type SearchHitDto = z.infer<typeof searchHitDto>;
export type SearchResultDto = z.infer<typeof searchResultDto>;
export type SuggestionDto = z.infer<typeof suggestionDto>;
export type CitationDto = z.infer<typeof citationDto>;
export type MessageDto = z.infer<typeof messageDto>;
export type ConversationDto = z.infer<typeof conversationDto>;
export type InsightDto = z.infer<typeof insightDto>;
export type InsightsDto = z.infer<typeof insightsDto>;
export type DashboardDto = z.infer<typeof dashboardDto>;
export type ActivityDto = z.infer<typeof activityDto>;
export type NotificationDto = z.infer<typeof notificationDto>;
export type NotificationsDto = z.infer<typeof notificationsDto>;
export type ShareDto = z.infer<typeof shareDto>;
export type CreatedShareDto = z.infer<typeof createdShareDto>;
export type PublicShareDto = z.infer<typeof publicShareDto>;
export type UsageDto = z.infer<typeof usageDto>;
export type ModelsDto = z.infer<typeof modelsDto>;

export interface ApiErrorBody {
  success: false;
  error: { code: string; message: string; details?: { path: string; message: string }[]; requestId?: string };
}

/** Events sent by POST /conversations/:id/messages. */
export type AskEvent =
  | { type: 'sources'; citations: CitationDto[] }
  | { type: 'delta'; text: string }
  | { type: 'done'; message: MessageDto; conversationTitle: string }
  | { type: 'error'; code: string; message: string };
