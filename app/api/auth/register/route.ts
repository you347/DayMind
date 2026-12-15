import type { NextResponse } from 'next/server';
import { attachSessionCookie, authErrorResponse, authService } from '@/lib/auth';
import { registerSchema } from '@/lib/auth/credentials';
import { registerLimiter } from '@/lib/auth/rate-limit';
import { fail, getClientIp, guardWrite, ok, readJsonBody } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 注册第二步：账号 + 密码 + 邮箱 + 邮箱验证码。
 * 验证码必须先通过 `POST /api/auth/register/code` 获取。
 */
export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const ip = getClientIp(request);
  const rate = await registerLimiter.check(`register:ip:${ip}`);
  if (!rate.allowed) {
    return fail(429, 'RATE_LIMITED', `注册过于频繁，请 ${rate.retryAfter} 秒后再试`, {
      'Retry-After': String(rate.retryAfter),
    });
  }

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = registerSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_REQUEST',
      `注册参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  try {
    const { user, session } = await authService.register(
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
