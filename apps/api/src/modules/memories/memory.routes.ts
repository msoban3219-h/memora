import { Router } from 'express';
import { z } from 'zod';
import {
  applySuggestionsSchema,
  createMemorySchema,
  createShareSchema,
  createdShareDto,
  duplicateGroupDto,
  exportSchema,
  flagSchema,
  listMemoriesSchema,
  memoryDetailDto,
  memoryListItemDto,
  memoryStatusDto,
  objectId,
  pageSchema,
  relatedDto,
  shareDto,
  signedUrlDto,
  updateMemorySchema,
  uploadMemorySchema,
  versionDto,
} from '@memora/shared';
import { aiLimiter, uploadLimiter } from '../../middleware/rateLimit.js';
import { createRoutes } from '../../utils/route.js';
import { SIGNED_URL_SECONDS } from '../files/storage.js';
import { uploadSingle } from '../files/upload.js';
import * as shares from '../sharing/share.service.js';
import * as extras from './extras.service.js';
import { streamExport } from './export.service.js';
import * as memories from './memory.service.js';

export const memoryRouter = Router();
const route = createRoutes(memoryRouter, 'Memories', '/memories');
const params = z.object({ id: objectId });

route(
  {
    method: 'get',
    path: '/',
    summary: 'List memories',
    query: listMemoriesSchema,
    response: z.array(memoryListItemDto),
  },
  async ({ userId, query }) => memories.listMemories(userId, query),
);
route(
  {
    method: 'post',
    path: '/',
    summary: 'Save a note, text or web address',
    body: createMemorySchema,
    response: memoryDetailDto,
    status: 201,
  },
  async ({ userId, body }) => memories.createMemory(userId, body),
);
route(
  {
    method: 'post',
    path: '/upload',
    summary: 'Upload a file for background processing',
    body: uploadMemorySchema,
    response: memoryDetailDto,
    status: 202,
    upload: true,
    use: [uploadLimiter, uploadSingle('file')],
  },
  async ({ userId, body, req }) => memories.createFromFile(userId, req.file, body),
);

// Fixed paths come before "/:id", which would otherwise match them.
route(
  {
    method: 'get',
    path: '/trash',
    summary: 'List deleted memories',
    query: pageSchema,
    response: z.array(memoryListItemDto),
  },
  async ({ userId, query }) => memories.listTrash(userId, query.limit, query.cursor),
);
route(
  {
    method: 'get',
    path: '/duplicates',
    summary: 'Find exact and very similar memories',
    response: z.array(duplicateGroupDto),
  },
  async ({ userId }) => extras.findDuplicates(userId),
);
route(
  { method: 'get', path: '/export', summary: 'Download all memories', query: exportSchema, produces: 'file' },
  async ({ userId, query, res }) => streamExport(userId, query.format, res),
);

route(
  { method: 'get', path: '/:id', summary: 'Read a memory', params, response: memoryDetailDto },
  async ({ userId, params: { id } }) => memories.viewMemory(userId, id),
);
route(
  {
    method: 'patch',
    path: '/:id',
    summary: 'Edit a memory',
    params,
    body: updateMemorySchema,
    response: memoryDetailDto,
  },
  async ({ userId, params: { id }, body }) => memories.updateMemory(userId, id, body),
);
route(
  { method: 'delete', path: '/:id', summary: 'Move a memory to the trash', params },
  async ({ userId, params: { id } }) => memories.moveToTrash(userId, id),
);
route(
  {
    method: 'post',
    path: '/:id/restore',
    summary: 'Restore from the trash',
    params,
    response: memoryDetailDto,
  },
  async ({ userId, params: { id } }) => memories.restoreFromTrash(userId, id),
);
route(
  { method: 'delete', path: '/:id/permanent', summary: 'Delete a trashed memory forever', params },
  async ({ userId, params: { id } }) => memories.deletePermanently(userId, id),
);
route(
  { method: 'put', path: '/:id/favorite', summary: 'Set or clear favorite', params, body: flagSchema },
  async ({ userId, params: { id }, body }) => memories.setFlag(userId, id, 'favorite', body.value),
);
route(
  { method: 'put', path: '/:id/archive', summary: 'Archive or unarchive', params, body: flagSchema },
  async ({ userId, params: { id }, body }) => memories.setFlag(userId, id, 'archive', body.value),
);
route(
  { method: 'get', path: '/:id/status', summary: 'Processing status', params, response: memoryStatusDto },
  async ({ userId, params: { id } }) => {
    const { status, processingError } = await memories.getOwned(userId, id);
    return { id, status, processingError };
  },
);
route(
  { method: 'post', path: '/:id/retry', summary: 'Retry failed processing', params, status: 202 },
  async ({ userId, params: { id } }) => {
    await memories.retry(userId, id);
    return { queued: true };
  },
);
route(
  {
    method: 'get',
    path: '/:id/file',
    summary: 'Get a short-lived link to the original file',
    params,
    response: signedUrlDto,
  },
  async ({ userId, params: { id } }) => ({
    url: await memories.getFileUrl(userId, id),
    expiresInSeconds: SIGNED_URL_SECONDS,
  }),
);
route(
  {
    method: 'get',
    path: '/:id/related',
    summary: 'Memories with similar meaning',
    params,
    response: z.array(relatedDto),
  },
  async ({ userId, params: { id } }) => extras.relatedMemories(userId, id),
);
route(
  {
    method: 'post',
    path: '/:id/suggestions',
    summary: 'Generate AI category, tags and summary',
    params,
    response: memoryDetailDto,
    use: [aiLimiter],
  },
  async ({ userId, params: { id } }) => extras.generateSuggestions(userId, id),
);
route(
  {
    method: 'post',
    path: '/:id/suggestions/apply',
    summary: 'Accept chosen suggestions',
    params,
    body: applySuggestionsSchema,
    response: memoryDetailDto,
  },
  async ({ userId, params: { id }, body }) => extras.applySuggestions(userId, id, body),
);
route(
  {
    method: 'get',
    path: '/:id/versions',
    summary: 'Earlier versions',
    params,
    response: z.array(versionDto),
  },
  async ({ userId, params: { id } }) => extras.listVersions(userId, id),
);
route(
  {
    method: 'post',
    path: '/:id/versions/:version/restore',
    summary: 'Restore an earlier version',
    params: params.extend({ version: z.coerce.number().int().min(1) }),
    response: memoryDetailDto,
  },
  async ({ userId, params: { id, version } }) => memories.restoreVersion(userId, id, version),
);
route(
  { method: 'get', path: '/:id/shares', summary: 'List share links', params, response: z.array(shareDto) },
  async ({ userId, params: { id } }) => shares.listShares(userId, id),
);
route(
  {
    method: 'post',
    path: '/:id/shares',
    summary: 'Create a share link',
    params,
    body: createShareSchema,
    response: createdShareDto,
    status: 201,
  },
  async ({ userId, params: { id }, body }) => shares.createShare(userId, id, body),
);
