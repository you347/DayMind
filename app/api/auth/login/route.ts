import type { NextResponse } from 'next/server';
import { attachSessionCookie, authErrorResponse, authService } from '@/lib/auth';
import { loginSchema } from '@/lib/auth/credentials';
import { loginEmailLimiter, loginIpLimiter } from '@/lib/auth/rate-limit';
import { fail, getClientIp, guardWrite, ok, readJsonBody, withRequestId } from '@/lib/http';
import { createRequestLogger } from '@/lib/observability';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<NextResponse> {
  const logger = createRequestLogger('api/auth/login', request);
  const respond = (response: NextResponse, data?: Record<string, unknown>) => {
    logger.finish(response.status, data);
    return withRequestId(response, logger.requestId);
  };

  const blocked = guardWrite(request);
  if (blocked) return respond(blocked);

  const ip = getClientIp(request);
  // 第一道：按 IP 限制总量（注册在前的撞库扫描）
  const ipRate = await loginIpLimiter.check(`login:ip:${ip}`);
  if (!ipRate.allowed) {
    return respond(
      fail(429, 'RATE_LIMITED', `尝试次数过多，请 ${ipRate.retryAfter} 秒后再试`, {
        'Retry-After': String(ipRate.retryAfter),
      }),
    );
  }

  const body = await readJsonBody(request);
  if (!body.valid) return respond(body.response);

  const parsed = loginSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return respond(
      fail(
        400,
        'INVALID_REQUEST',
        `登录参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
      ),
    );
  }

  // 第二道：按账号/邮箱限制，避免单账号被针对爆破
  const accountKey = `login:identifier:${parsed.data.identifier}`;
  const accountRate = await loginEmailLimiter.check(accountKey);
  if (!accountRate.allowed) {
    return respond(
      fail(429, 'RATE_LIMITED', `该账号尝试次数过多，请 ${accountRate.retryAfter} 秒后再试`, {
        'Retry-After': String(accountRate.retryAfter),
      }),
    );
  }

  try {
    const { user, session } = await authService.login(
      parsed.data,
      request.headers.get('user-agent'),
    );
    // 登录成功后解封邮箱计数，避免正常用户被之前的输错拖住
    await loginEmailLimiter.reset(accountKey);

    const response = ok({ user });
    attachSessionCookie(response, session, request);
    return respond(response, { userId: user.id });
  } catch (error) {
    return respond(authErrorResponse(error));
  }
}
