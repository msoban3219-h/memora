import { Router } from 'express';
import { z } from 'zod';
import {
  activityDto,
  askSchema,
  collectionDetailDto,
  collectionDto,
  collectionSchema,
  conversationDto,
  createConversationSchema,
  dashboardDto,
  insightDto,
  insightsDto,
  memoryIdsSchema,
  messageDto,
  modelsDto,
  notificationsDto,
  objectId,
  pageSchema,
  publicConfigDto,
  publicShareDto,
  renameConversationSchema,
  renameTagSchema,
  searchResultDto,
  searchSchema,
  suggestSchema,
  suggestionDto,
  tagDto,
  updateCollectionSchema,
  usageDto,
} from '@memora/shared';
import { getAi } from '../ai/provider.js';
import { env } from '../config/env.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import { notFound } from '../utils/errors.js';
import { canSendMail } from '../utils/mailer.js';
import { createRoutes } from '../utils/route.js';
import { authRouter, googleEnabled } from './auth/auth.routes.js';
import * as collections from './collections/collection.service.js';
import * as conversations from './conversations/conversation.service.js';
import { openSignedFile } from './files/storage.js';
import * as insights from './insights/insight.service.js';
import { memoryRouter } from './memories/memory.routes.js';
import * as notifications from './notifications/notification.service.js';
import { search, suggest } from './search/search.service.js';
import * as shares from './sharing/share.service.js';
import * as overview from './usage/overview.service.js';
import { userRouter } from './users/user.routes.js';

export const apiRouter = Router();
apiRouter.use('/auth', authRouter);
apiRouter.use('/users', userRouter);
apiRouter.use('/memories', memoryRouter);

const params = z.object({ id: objectId });
const tagged = (tag: string) => createRoutes(apiRouter, tag, '');

const collection = tagged('Collections');
collection(
  { method: 'get', path: '/collections', summary: 'List collections', response: z.array(collectionDto) },
  async ({ userId }) => collections.listCollections(userId),
);
collection(
  {
    method: 'post',
    path: '/collections',
    summary: 'Create a collection',
    body: collectionSchema,
    response: collectionDto,
    status: 201,
  },
  async ({ userId, body }) => collections.createCollection(userId, body),
);
collection(
  {
    method: 'get',
    path: '/collections/:id',
    summary: 'Collection with statistics',
    params,
    response: collectionDetailDto,
  },
  async ({ userId, params: { id } }) => collections.getCollection(userId, id),
);
collection(
  {
    method: 'patch',
    path: '/collections/:id',
    summary: 'Edit a collection',
    params,
    body: updateCollectionSchema,
    response: collectionDetailDto,
  },
  async ({ userId, params: { id }, body }) => collections.updateCollection(userId, id, body),
);
collection(
  {
    method: 'delete',
    path: '/collections/:id',
    summary: 'Delete a collection and keep its memories',
    params,
  },
  async ({ userId, params: { id } }) => collections.deleteCollection(userId, id),
);
collection(
  {
    method: 'post',
    path: '/collections/:id/memories',
    summary: 'Add memories',
    params,
    body: memoryIdsSchema,
  },
  async ({ userId, params: { id }, body }) => collections.changeMembers(userId, id, body.memoryIds, 'add'),
);
collection(
  {
    method: 'delete',
    path: '/collections/:id/memories',
    summary: 'Remove memories',
    params,
    body: memoryIdsSchema,
  },
  async ({ userId, params: { id }, body }) => collections.changeMembers(userId, id, body.memoryIds, 'remove'),
);

const tag = tagged('Tags');
tag(
  { method: 'get', path: '/tags', summary: 'List tags with counts', response: z.array(tagDto) },
  async ({ userId }) => collections.listTags(userId),
);
tag(
  { method: 'patch', path: '/tags/:id', summary: 'Rename or merge a tag', params, body: renameTagSchema },
  async ({ userId, params: { id }, body }) => collections.renameTag(userId, id, body.name),
);
tag(
  { method: 'delete', path: '/tags/:id', summary: 'Delete a tag', params },
  async ({ userId, params: { id } }) => collections.deleteTag(userId, id),
);

const find = tagged('Search');
find(
  {
    method: 'get',
    path: '/search',
    summary: 'Keyword, semantic or hybrid search',
    query: searchSchema,
    response: searchResultDto,
  },
  async ({ userId, query }) => search(userId, query),
);
find(
  {
    method: 'get',
    path: '/search/suggestions',
    summary: 'Autocomplete titles and tags',
    query: suggestSchema,
    response: z.array(suggestionDto),
  },
  async ({ userId, query }) => suggest(userId, query.q),
);

const chat = tagged('Assistant');
chat(
  {
    method: 'get',
    path: '/conversations',
    summary: 'List conversations',
    query: pageSchema,
    response: z.array(conversationDto),
  },
  async ({ userId, query }) => conversations.listConversations(userId, query.limit, query.cursor),
);
chat(
  {
    method: 'post',
    path: '/conversations',
    summary: 'Start a conversation',
    body: createConversationSchema,
    response: conversationDto,
    status: 201,
  },
  async ({ userId, body }) => conversations.createConversation(userId, body),
);
chat(
  {
    method: 'get',
    path: '/conversations/:id',
    summary: 'Read a conversation',
    params,
    response: conversationDto,
  },
  async ({ userId, params: { id } }) => conversations.getConversation(userId, id),
);
chat(
  {
    method: 'patch',
    path: '/conversations/:id',
    summary: 'Rename a conversation',
    params,
    body: renameConversationSchema,
    response: conversationDto,
  },
  async ({ userId, params: { id }, body }) => conversations.renameConversation(userId, id, body.title),
);
chat(
  { method: 'delete', path: '/conversations/:id', summary: 'Delete a conversation', params },
  async ({ userId, params: { id } }) => conversations.deleteConversation(userId, id),
);
chat(
  {
    method: 'get',
    path: '/conversations/:id/messages',
    summary: 'Message history',
    params,
    query: pageSchema,
    response: z.array(messageDto),
  },
  async ({ userId, params: { id }, query }) =>
    conversations.listMessages(userId, id, query.limit, query.cursor),
);
chat(
  {
    method: 'post',
    path: '/conversations/:id/messages',
    summary: 'Ask a question. Streams sources, delta, done and error events',
    params,
    body: askSchema,
    produces: 'text/event-stream',
    use: [aiLimiter],
  },
  async ({ userId, params: { id }, body, res }) => {
    const prepared = await conversations.prepareQuestion(userId, id);
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // Stops nginx from holding back the stream.
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    for await (const event of conversations.answerQuestion(userId, prepared, body.question, abort.signal)) {
      if (!res.destroyed) res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
    res.end();
  },
);

const overviewRoutes = tagged('Overview');
overviewRoutes(
  { method: 'get', path: '/dashboard', summary: 'Dashboard data', response: dashboardDto },
  async ({ userId }) => overview.getDashboard(userId),
);
overviewRoutes(
  { method: 'get', path: '/activity', summary: 'Recent activity', response: z.array(activityDto) },
  async ({ userId }) => overview.getActivity(userId),
);
overviewRoutes(
  { method: 'get', path: '/usage', summary: 'Storage and AI token usage', response: usageDto },
  async ({ userId }) => overview.getUsage(userId),
);
overviewRoutes(
  { method: 'get', path: '/insights', summary: 'Topics and weekly reports', response: insightsDto },
  async ({ userId }) => insights.getInsights(userId),
);
overviewRoutes(
  {
    method: 'post',
    path: '/insights/generate',
    summary: 'Write this week’s report now',
    response: insightDto,
    use: [aiLimiter],
  },
  async ({ userId }) => insights.generateInsight(userId),
);

const notice = tagged('Notifications');
notice(
  { method: 'get', path: '/notifications', summary: 'Latest notifications', response: notificationsDto },
  async ({ userId }) => notifications.listNotifications(userId),
);
notice({ method: 'post', path: '/notifications/read-all', summary: 'Mark all as read' }, async ({ userId }) =>
  notifications.markAllRead(userId),
);
notice(
  { method: 'patch', path: '/notifications/:id/read', summary: 'Mark one as read', params },
  async ({ userId, params: { id } }) => notifications.markRead(userId, id),
);

const share = tagged('Sharing');
share(
  { method: 'delete', path: '/shares/:id', summary: 'Revoke a share link', params },
  async ({ userId, params: { id } }) => shares.revokeShare(userId, id),
);
share(
  {
    method: 'get',
    path: '/public/shares/:token',
    summary: 'Open a shared memory',
    auth: false,
    params: z.object({ token: z.string().min(20).max(100) }),
    response: publicShareDto,
  },
  async ({ params: { token }, res }) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return shares.openShare(token);
  },
);

const system = tagged('System');
system(
  {
    method: 'get',
    path: '/config',
    summary: 'Which optional features are enabled',
    auth: false,
    response: publicConfigDto,
  },
  async () => ({
    googleSignIn: googleEnabled,
    aiAvailable: getAi() !== null,
    passwordReset: canSendMail,
    maxUploadMb: env.MAX_UPLOAD_MB,
  }),
);
system(
  { method: 'get', path: '/ai/models', summary: 'AI models you can choose', response: modelsDto },
  async () => ({
    available: getAi() !== null,
    defaultModel: env.AI_CHAT_MODEL,
    models: env.AI_ALLOWED_MODELS,
  }),
);
if (env.STORAGE_DRIVER !== 's3') {
  system(
    {
      method: 'get',
      path: '/files/:token',
      summary: 'Open a signed file link',
      auth: false,
      params: z.object({ token: z.string().max(3000) }),
      produces: 'file',
    },
    async ({ params: { token }, res }) => {
      const file = openSignedFile(token);
      if (!file) throw notFound('File');
      res.setHeader('Content-Type', file.contentType);
      res.setHeader('Content-Disposition', file.disposition);
      res.setHeader('Cache-Control', 'private, max-age=300');
      // Uploaded files are untrusted: even if one contained markup, it could not run scripts.
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      await new Promise<void>((resolve, reject) => {
        file.stream.on('error', () => reject(notFound('File')));
        res.on('close', resolve);
        file.stream.pipe(res);
      });
    },
  );
}
