import type { z } from 'zod';
import { prisma } from './db';
import { toNotificationData } from './mappers';
import { notificationCreateSchema } from './schemas';
import type { NotificationData } from '@/app/types';

export type NotificationInput = z.infer<typeof notificationCreateSchema>;

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

export async function listActiveNotifications(
  userId: string,
  now: Date = new Date(),
): Promise<NotificationData[]> {
  const rows = await prisma.notification.findMany({
    where: {
      userId,
      readAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 20,
  });
  return rows.map(toNotificationData);
}

export async function createNotification(
  userId: string,
  input: NotificationInput,
  now: Date = new Date(),
): Promise<NotificationData> {
  const data = {
    title: input.title,
    body: input.body,
    level: input.level,
    expiresAt: input.expiresAt ? new Date(input.expiresAt) : new Date(now.getTime() + DEFAULT_TTL_MS),
  };

  if (!input.dedupeKey) {
    const row = await prisma.notification.create({ data: { ...data, userId } });
    return toNotificationData(row);
  }

  const row = await prisma.notification.upsert({
    where: { userId_dedupeKey: { userId, dedupeKey: input.dedupeKey } },
    create: { ...data, userId, dedupeKey: input.dedupeKey },
    update: data,
  });
  return toNotificationData(row);
}

export async function dismissNotification(userId: string, id: string): Promise<boolean> {
  const result = await prisma.notification.updateMany({
    where: { id, userId },
    data: { readAt: new Date() },
  });
  return result.count > 0;
}
/** 通知中心单条记录：附带 read 状态，已读与未读一起返回 */
export interface NotificationCenterRecord {
  id: string;
  title: string;
  body: string;
  level: 'info' | 'success' | 'warning';
  createdAt: string;
  expiresAt: string | null;
  read: boolean;
}

const NOTIFICATION_CENTER_LIMIT = 30;

/** 通知中心：最近 30 条（含已读与未读），按创建时间倒序 */
export async function listNotificationCenter(
  userId: string,
): Promise<NotificationCenterRecord[]> {
  const rows = await prisma.notification.findMany({
    where: { userId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: NOTIFICATION_CENTER_LIMIT,
  });
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    level:
      row.level === 'success' || row.level === 'warning' ? row.level : 'info',
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    read: row.readAt !== null,
  }));
}

/** 全部标记已读，返回本次更新条数（已读的不再计入） */
export async function markAllNotificationsRead(userId: string): Promise<number> {
  const result = await prisma.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
  return result.count;
}
