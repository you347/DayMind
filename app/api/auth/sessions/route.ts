import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { hashSessionToken, readSessionToken } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { fail, logApi, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 当前账号的登录设备与最近登录事件；设备标识只暴露 tokenHash 前 16 位。 */
export async function GET(): Promise<NextResponse> {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  try {
    const token = await readSessionToken();
    const currentHash = token ? hashSessionToken(token) : null;

    const sessions = await prisma.session.findMany({
      where: { userId: auth.user.id },
      orderBy: { lastSeenAt: 'desc' },
      take: 20,
    });
    const events = await prisma.loginEvent.findMany({
      where: { userId: auth.user.id },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });

    return ok({
      sessions: sessions.map((session) => ({
        id: session.tokenHash.slice(0, 16),
        userAgent: session.userAgent,
        createdAt: session.createdAt.toISOString(),
        lastSeenAt: session.lastSeenAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
        current: currentHash !== null && session.tokenHash === currentHash,
      })),
      events: events.map((event) => ({
        id: event.id,
        email: event.email,
        success: event.success,
        reason: event.reason,
        ip: event.ip,
        createdAt: event.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    logApi('api/auth/sessions', 'error', 'list_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'SESSION_LIST_FAILED', '读取登录设备失败，请稍后重试');
  }
}