import type { Types } from 'mongoose';
import type { NotificationDto, NotificationsDto } from '@memora/shared';
import { notFound } from '../../utils/errors.js';
import { Notification, type NotificationFields } from './notification.model.js';

export async function notify(
  userId: string | Types.ObjectId,
  input: Pick<NotificationFields, 'type' | 'title' | 'body'> & { memoryId?: Types.ObjectId; link?: string },
): Promise<void> {
  await Notification.create({
    userId,
    type: input.type,
    title: input.title,
    body: input.body,
    memoryId: input.memoryId ?? null,
    link: input.link ?? (input.memoryId ? `/app/memories/${input.memoryId.toString()}` : null),
  });
}

export async function listNotifications(userId: string): Promise<NotificationsDto> {
  const [items, unread] = await Promise.all([
    Notification.find({ userId }).sort({ createdAt: -1, _id: -1 }).limit(30),
    Notification.countDocuments({ userId, readAt: null }),
  ]);
  return {
    unread,
    items: items.map((item): NotificationDto => ({
      id: item.id as string,
      type: item.type,
      title: item.title,
      body: item.body,
      link: item.link,
      read: Boolean(item.readAt),
      createdAt: item.createdAt.toISOString(),
    })),
  };
}

export async function markRead(userId: string, id: string): Promise<void> {
  const result = await Notification.updateOne({ _id: id, userId }, { readAt: new Date() });
  if (!result.matchedCount) throw notFound('Notification');
}
export async function markAllRead(userId: string): Promise<void> {
  await Notification.updateMany({ userId, readAt: null }, { readAt: new Date() });
}
