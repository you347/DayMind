import type { NextResponse } from 'next/server';
import { attachSessionCookie, authErrorResponse, authService } from '@/lib/auth';
import { loginCodeSchema } from '@/lib/auth/credentials';
import { loginIpLimiter } from '@/lib/auth/rate-limit';
import { fail, getClientIp, guardWrite, ok, readJsonBody } from '@/lib/http';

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
    const response = ok({ user });
    attachSessionCookie(response, session, request);
    return response;
  } catch (error) {
    return authErrorResponse(error);
  }
}
