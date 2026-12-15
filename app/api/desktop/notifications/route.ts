import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { fail, ok } from '@/lib/http';
import { desktopDeviceIdSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface DesktopPayload {
  title?: string;
  body?: string;
  tag?: string;
  url?: string;
  kind?: string;
  taskId?: string;
}

/**
 * Electron 主进程轮询未读桌面通知：返回并标记已投递（deliveredAt），只取当前用户自己的设备队列。
 * 响应保持最多 20 条，按创建时间升序，保证顺序展示。
 */
export async function GET(request: Request): Promise<NextResponse> {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const rawDeviceId = new URL(request.url).searchParams.get('deviceId') ?? '';
  const parsed = desktopDeviceIdSchema.safeParse(rawDeviceId);
  if (!parsed.success) {
    return fail(400, 'INVALID_REQUEST', '桌面设备标识不合法');
  }

  const endpoint = `desktop://${parsed.data.toLowerCase()}`;
  try {
    const subscription = await prisma.pushSubscription.findFirst({
      where: { endpoint, userId: auth.user.id, kind: 'desktop' },
      select: { id: true },
    });
    if (!subscription) return ok({ notifications: [] });

    const rows = await prisma.desktopNotification.findMany({
      where: { subscriptionId: subscription.id, deliveredAt: null },
      orderBy: { createdAt: 'asc' },
      take: 20,
      select: { id: true, payload: true },
    });
    if (rows.length === 0) return ok({ notifications: [] });

    await prisma.desktopNotification.updateMany({
      where: { id: { in: rows.map((row) => row.id) }, deliveredAt: null },
      data: { deliveredAt: new Date() },
    });

    const notifications = rows.map((row) => {
      let payload: DesktopPayload = {};
      try {
        payload = JSON.parse(row.payload) as DesktopPayload;
      } catch {
        payload = {};
      }
      return {
        id: row.id,
        title: payload.title ?? 'DayMind 提醒',
        body: payload.body ?? '',
        tag: payload.tag ?? row.id,
        url: payload.url ?? '/',
        kind: payload.kind ?? 'reminder',
      };
    });
    return ok({ notifications });
  } catch {
    return fail(500, 'DATABASE_ERROR', '读取桌面通知失败，请稍后重试');
  }
}
