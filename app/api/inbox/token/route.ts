import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { fail, guardWrite, logApi, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 16 字节随机 → 22 个 base64url 字符，够长且可直接放进 URL */
const TOKEN_BYTES = 16;

function newInboxToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

function errorCodeOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : null;
}

function inboxLink(token: string): { token: string; url: string } {
  // 相对路径：部署域名与端口都由前端自己拼，避免把 Host 写进数据库或响应
  return { token, url: `/inbox/${token}` };
}

/**
 * 首次生成：只在 inboxToken 仍为空时写入。
 *
 * 两个请求同时发现为空时都走 updateMany，条件里带 inboxToken: null，
 * 数据库只会让其中一个更新成功；输掉的一方回读已写入的 token，
 * 双方拿到的链接完全一致，不会互相把对方的链接顶掉。
 */
async function ensureToken(userId: string): Promise<string> {
  const current = await prisma.user.findUnique({
    where: { id: userId },
    select: { inboxToken: true },
  });
  if (!current) throw new AppError('UNAUTHORIZED', undefined, '请先登录后再操作');
  if (current.inboxToken) return current.inboxToken;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = newInboxToken();
    try {
      const { count } = await prisma.user.updateMany({
        where: { id: userId, inboxToken: null },
        data: { inboxToken: token },
      });
      if (count > 0) return token;

      const latest = await prisma.user.findUnique({
        where: { id: userId },
        select: { inboxToken: true },
      });
      if (!latest) throw new AppError('UNAUTHORIZED', undefined, '请先登录后再操作');
      if (latest.inboxToken) return latest.inboxToken;
      // 极少数情况：读到空但更新没生效（用户被并发重置），再走一轮
    } catch (error) {
      // 唯一索引碰撞（别的账号刚好生成了同一个令牌）：换一个再试
      if (errorCodeOf(error) === 'P2002') continue;
      throw error;
    }
  }

  throw new AppError('DATABASE_ERROR', undefined, '生成捕获链接失败，请稍后重试');
}

/** 强制重置：旧链接立即失效；同样处理令牌碰撞与账号被删 */
async function rotateToken(userId: string): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = newInboxToken();
    try {
      await prisma.user.update({
        where: { id: userId },
        data: { inboxToken: token },
        select: { id: true },
      });
      return token;
    } catch (error) {
      const code = errorCodeOf(error);
      if (code === 'P2002') continue;
      if (code === 'P2025') throw new AppError('UNAUTHORIZED', undefined, '请先登录后再操作');
      throw error;
    }
  }

  throw new AppError('DATABASE_ERROR', undefined, '重新生成捕获链接失败，请稍后重试');
}

/** 读取当前捕获链接；没有就生成一个 */
export async function GET(): Promise<NextResponse> {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  try {
    const token = await ensureToken(auth.user.id);
    return ok(inboxLink(token));
  } catch (error) {
    if (error instanceof AppError) return fail(error.status, error.code, error.message);
    logApi('api/inbox/token', 'error', 'get_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'DATABASE_ERROR', '生成捕获链接失败，请稍后重试');
  }
}

/** 强制重新生成：旧链接立刻失效，用于链接外泄后自救 */
export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  try {
    const token = await rotateToken(auth.user.id);
    logApi('api/inbox/token', 'info', 'rotated', { userId: auth.user.id });
    return ok(inboxLink(token));
  } catch (error) {
    if (error instanceof AppError) return fail(error.status, error.code, error.message);
    logApi('api/inbox/token', 'error', 'rotate_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'DATABASE_ERROR', '重新生成捕获链接失败，请稍后重试');
  }
}
