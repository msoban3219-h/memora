import type { CreateShareInput, CreatedShareDto, PublicShareDto, ShareDto } from '@memora/shared';
import { env } from '../../config/env.js';
import { randomToken, sha256 } from '../../utils/crypto.js';
import { notFound } from '../../utils/errors.js';
import { getStorage } from '../files/storage.js';
import { Memory, StoredDocument } from '../memories/memory.model.js';
import { getOwned } from '../memories/memory.service.js';
import { User } from '../users/user.model.js';
import { SharedMemory, type ShareFields } from './share.model.js';

const toDto = (share: ShareFields & { id?: string }): ShareDto => ({
  id: share.id ?? '',
  createdAt: share.createdAt.toISOString(),
  expiresAt: share.expiresAt?.toISOString() ?? null,
  revokedAt: share.revokedAt?.toISOString() ?? null,
  includeFile: share.includeFile,
  viewCount: share.viewCount,
});

export async function listShares(userId: string, memoryId: string): Promise<ShareDto[]> {
  await getOwned(userId, memoryId);
  return (await SharedMemory.find({ userId, memoryId }).sort({ createdAt: -1 })).map(toDto);
}

/** The link is shown once. Only a hash is stored, so a database leak does not reveal working links. */
export async function createShare(
  userId: string,
  memoryId: string,
  input: CreateShareInput,
): Promise<CreatedShareDto> {
  await getOwned(userId, memoryId);
  const token = randomToken();
  const share = await SharedMemory.create({
    userId,
    memoryId,
    tokenHash: sha256(token),
    includeFile: input.includeFile,
    expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null,
  });
  return { ...toDto(share), url: `${env.WEB_URL}/s/${token}` };
}

export async function revokeShare(userId: string, id: string): Promise<void> {
  const result = await SharedMemory.updateOne(
    { _id: id, userId, revokedAt: null },
    { revokedAt: new Date() },
  );
  if (!result.matchedCount) throw notFound('Share link');
}

/** Public. Returns a fixed list of fields and never the owner, category, collections or AI data. */
export async function openShare(token: string): Promise<PublicShareDto> {
  const share = await SharedMemory.findOne({
    tokenHash: sha256(token),
    revokedAt: null,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
  }).setOptions({ allTenants: true });
  const missing = () => notFound('This shared memory');
  if (!share) throw missing();
  const { userId, memoryId } = share;
  const [memory, owner] = await Promise.all([
    Memory.findOne({ _id: memoryId, userId, deletedAt: null }),
    User.exists({ _id: userId, deletedAt: null }),
  ]);
  if (!memory || !owner) throw missing();
  const document = share.includeFile ? await StoredDocument.findOne({ userId, memoryId }) : null;
  await SharedMemory.updateOne({ _id: share._id, userId }, { $inc: { viewCount: 1 } });
  return {
    title: memory.title,
    description: memory.description,
    type: memory.type,
    content: memory.content,
    tags: [...memory.tags],
    sourceUrl: memory.sourceUrl,
    fileUrl: document
      ? await getStorage().signedUrl(document.storageKey, {
          contentType: document.mimeType,
          downloadName: document.originalName,
        })
      : null,
    updatedAt: memory.updatedAt.toISOString(),
  };
}
