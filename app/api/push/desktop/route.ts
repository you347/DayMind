import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { fail, guardWrite, ok, readJsonBody } from '@/lib/http';
import { desktopDeviceIdSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Electron 桌面壳登记（kind=desktop）：调度器遇到到期提醒会写入 DesktopNotification 队列，
 * 主进程轮询拉取后弹系统原生通知。同一设备换账号登录时改绑到新用户并清掉旧账号未读队列。
 */
export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = desktopDeviceIdSchema.safeParse(
    (body.value as { deviceId?: unknown } | null)?.deviceId,
  );
  if (!parsed.success) {
    return fail(400, 'INVALID_REQUEST', '桌面设备标识不合法');
  }

  const endpoint = `desktop://${parsed.data.toLowerCase()}`;
  const userAgent = request.headers.get('user-agent')?.slice(0, 512) ?? null;

  try {
    const existing = await prisma.pushSubscription.findUnique({
      where: { endpoint },
      select: { id: true, userId: true },
    });
    if (existing && existing.userId !== auth.user.id) {
      await prisma.desktopNotification.deleteMany({
        where: { subscriptionId: existing.id, deliveredAt: null },
      });
    }
    await prisma.pushSubscription.upsert({
      where: { endpoint },
      update: {
        userId: auth.user.id,
        kind: 'desktop',
        p256dh: '',
        auth: '',
        userAgent,
        failureCount: 0,
      },
      create: {
        userId: auth.user.id,
        kind: 'desktop',
        endpoint,
        p256dh: '',
        auth: '',
        userAgent,
      },
    });
    return ok({ subscribed: true });
  } catch {
    return fail(500, 'DATABASE_ERROR', '登记桌面通知失败，请稍后重试');
  }
}
