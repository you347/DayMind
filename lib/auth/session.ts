import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { prisma } from '../db';

/**
 * 会话：cookie 里放 256 位随机令牌，数据库只存 SHA-256 摘要。
 * 这样即使数据库泄露，也无法直接拿库里的值冒充登录态。
 *
 * 选不透明会话令牌而不是 JWT：
 * - 单实例 + SQLite，查一次库的成本可以接受；
 * - 需要「退出登录立即失效」「改密码踢掉其它设备」，JWT 反而要额外做黑名单。
 */

export const SESSION_COOKIE = 'daymind_session';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** 剩余不足 20 天时滑动续期，避免活跃用户被强制下线 */
const REFRESH_THRESHOLD_MS = 20 * 24 * 60 * 60 * 1000;
/** lastSeenAt 按 5 分钟节流写入，避免每个请求都产生一次 UPDATE */
const LAST_SEEN_THRESHOLD_MS = 5 * 60 * 1000;

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}

export interface SessionTicket {
  token: string;
  expiresAt: Date;
}

export function createSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sessionExpiry(now: number = Date.now()): Date {
  return new Date(now + SESSION_TTL_MS);
}

/** 从 cookies() 读原始令牌（Route Handler 与 Server Component 都可用） */
export async function readSessionToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value ?? null;
}

/**
 * 校验令牌并返回用户。过期会话顺手清理；快过期时滑动续期。
 * 任何数据库异常都当作未登录，不让鉴权故障变成 500。
 */
export async function resolveSession(token: string): Promise<AuthUser | null> {
  if (!token) return null;
  const tokenHash = hashSessionToken(token);

  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          username: true,
          email: true,
          displayName: true,
          emailVerified: true,
        },
      },
    },
  });
  if (!session) return null;

  const now = Date.now();
  if (session.expiresAt.getTime() <= now) {
    await prisma.session.deleteMany({ where: { tokenHash } }).catch(() => undefined);
    return null;
  }

  if (session.expiresAt.getTime() - now < REFRESH_THRESHOLD_MS) {
    await prisma.session
      .update({ where: { tokenHash }, data: { expiresAt: sessionExpiry(now) } })
      .catch(() => undefined);
  }

  if (now - session.lastSeenAt.getTime() > LAST_SEEN_THRESHOLD_MS) {
    await prisma.session
      .update({ where: { tokenHash }, data: { lastSeenAt: new Date(now) } })
      .catch(() => undefined);
  }

  return session.user;
}

/** 当前请求的登录用户；未登录返回 null */
export async function getSessionUser(): Promise<AuthUser | null> {
  try {
    const token = await readSessionToken();
    if (!token) return null;
    return await resolveSession(token);
  } catch {
    return null;
  }
}

/** 创建会话并顺手清理过期记录 */
export async function createSessionForUser(
  userId: string,
  userAgent?: string | null,
): Promise<SessionTicket> {
  const token = createSessionToken();
  const expiresAt = sessionExpiry();

  await prisma.session.create({
    data: {
      tokenHash: hashSessionToken(token),
      userId,
      expiresAt,
      userAgent: userAgent?.slice(0, 200) ?? null,
    },
  });

  await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => undefined);

  return { token, expiresAt };
}

/** 是否走了 HTTPS：反向代理用 x-forwarded-proto，本地 http 调试要允许不安全 cookie */
function isSecureRequest(request: Request): boolean {
  const forwardedProto = request.headers.get('x-forwarded-proto');
  if (forwardedProto) return forwardedProto.split(',')[0]?.trim() === 'https';
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function attachSessionCookie(
  response: NextResponse,
  ticket: SessionTicket,
  request: Request,
): void {
  response.cookies.set({
    name: SESSION_COOKIE,
    value: ticket.token,
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(request),
    path: '/',
    expires: ticket.expiresAt,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set({
    name: SESSION_COOKIE,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}
