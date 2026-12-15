import type { NextResponse } from 'next/server';
import { attachSessionCookie, authErrorResponse, authService } from '@/lib/auth';
import { loginCodeSchema } from '@/lib/auth/credentials';
import { loginIpLimiter } from '@/lib/auth/rate-limit';
import { prisma } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { fail, getClientIp, guardWrite, ok, readJsonBody } from '@/lib/http';
import { recordLoginEvent } from '@/lib/security-events';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 验证码登录第二步：邮箱 + 6 位验证码换会话（一次性，用后作废） */
export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const ip = getClientIp(request);
  const rate = await loginIpLimiter.check(`login-code:ip:${ip}`);
  if (!rate.allowed) {
    return fail(429, 'RATE_LIMITED', `尝试次数过多，请 ${rate.retryAfter} 秒后再试`, {
      'Retry-After': String(rate.retryAfter),
    });
  }

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = loginCodeSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(400, 'INVALID_REQUEST', issue?.message ?? '验证码格式不正确');
  }

  try {
    const { user, session } = await authService.loginWithCode(
      parsed.data,
      request.headers.get('user-agent'),
    );
    await recordLoginEvent({
      userId: user.id,
      email: user.email,
      success: true,
      reason: null,
      ip,
      userAgent: request.headers.get('user-agent'),
    });

    const response = ok({ user });
    attachSessionCookie(response, session, request);
    return response;
  } catch (error) {
    const failureUser = await prisma.user
      .findUnique({ where: { email: parsed.data.email }, select: { id: true } })
      .catch(() => null);

    await recordLoginEvent({
      userId: failureUser?.id ?? null,
      email: parsed.data.email,
      success: false,
      reason: error instanceof AppError ? error.code : 'UNKNOWN',
      ip,
      userAgent: request.headers.get('user-agent'),
    });

    return authErrorResponse(error);
  }
}
