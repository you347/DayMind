import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Notification } from '@prisma/client';

const db = vi.hoisted(() => ({
  notification: {
    findMany: vi.fn(),
    create: vi.fn(),
    upsert: vi.fn(),
    updateMany: vi.fn(),
  },
}));

vi.mock('./db', () => ({ prisma: db }));

const { createNotification, dismissNotification, listActiveNotifications } = await import(
  './notifications'
);

function row(overrides: Partial<Notification> = {}): Notification {
  return {
    id: 'n1',
    userId: 'u1',
    title: '任务回顾',
    body: '先复核关键结论',
    level: 'info',
    dedupeKey: 'verbot:task-1:run-1',
    readAt: null,
    expiresAt: new Date('2026-11-28T10:00:00.000Z'),
    createdAt: new Date('2026-11-27T10:00:00.000Z'),
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('listActiveNotifications', () => {
  it('只查当前用户未读且未过期的通知，并按新到旧返回', async () => {
    const now = new Date('2026-11-27T12:00:00.000Z');
    db.notification.findMany.mockResolvedValue([row()]);

    const result = await listActiveNotifications('u1', now);

    expect(db.notification.findMany).toHaveBeenCalledWith({
      where: {
        userId: 'u1',
        readAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 20,
    });
    expect(result).toEqual([
      {
        id: 'n1',
        title: '任务回顾',
        body: '先复核关键结论',
        level: 'info',
        createdAt: '2026-11-27T10:00:00.000Z',
        expiresAt: '2026-11-28T10:00:00.000Z',
      },
    ]);
  });

  it('未知级别回退为 info', async () => {
    db.notification.findMany.mockResolvedValue([row({ level: 'urgent', expiresAt: null })]);
    const [notification] = await listActiveNotifications('u1');
    expect(notification.level).toBe('info');
    expect(notification.expiresAt).toBeNull();
  });
});

describe('createNotification', () => {
  it('没有 dedupeKey 时创建通知，并默认 24 小时过期', async () => {
    const now = new Date('2026-11-27T10:00:00.000Z');
    db.notification.create.mockResolvedValue(row({ dedupeKey: null }));

    await createNotification(
      'u1',
      { title: '提醒', body: '内容', level: 'success', dedupeKey: undefined },
      now,
    );

    expect(db.notification.create).toHaveBeenCalledWith({
      data: {
        userId: 'u1',
        title: '提醒',
        body: '内容',
        level: 'success',
        expiresAt: new Date('2026-11-28T10:00:00.000Z'),
      },
    });
  });

  it('有 dedupeKey 时按用户幂等 upsert', async () => {
    db.notification.upsert.mockResolvedValue(row());
    const input = {
      title: '任务回顾',
      body: '先复核关键结论',
      level: 'info' as const,
      dedupeKey: 'verbot:task-1:run-1',
      expiresAt: '2026-11-28T10:00:00Z',
    };

    await createNotification('u1', input);

    expect(db.notification.upsert).toHaveBeenCalledWith({
      where: { userId_dedupeKey: { userId: 'u1', dedupeKey: input.dedupeKey } },
      create: {
        userId: 'u1',
        title: input.title,
        body: input.body,
        level: input.level,
        dedupeKey: input.dedupeKey,
        expiresAt: new Date(input.expiresAt),
      },
      update: {
        title: input.title,
        body: input.body,
        level: input.level,
        expiresAt: new Date(input.expiresAt),
      },
    });
  });
});

describe('dismissNotification', () => {
  it('更新条件始终带 userId，避免越权标记已读', async () => {
    db.notification.updateMany.mockResolvedValue({ count: 1 });
    await expect(dismissNotification('u1', 'n1')).resolves.toBe(true);
    expect(db.notification.updateMany).toHaveBeenCalledWith({
      where: { id: 'n1', userId: 'u1' },
      data: { readAt: expect.any(Date) },
    });
  });

  it('通知不存在时返回 false', async () => {
    db.notification.updateMany.mockResolvedValue({ count: 0 });
    await expect(dismissNotification('u1', 'missing')).resolves.toBe(false);
  });
});
