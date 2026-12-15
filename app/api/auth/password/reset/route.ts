import type { NextResponse } from 'next/server';
import { authErrorResponse, authService } from '@/lib/auth';
import { resetPasswordSchema } from '@/lib/auth/credentials';
import { forgotIpLimiter, resetPasswordLimiter } from '@/lib/auth/rate-limit';
import { fail, getClientIp, guardWrite, ok, readJsonBody } from '@/lib/http';
import { isMailConfigured } from '@/lib/mail/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 用邮箱验证码重置密码；成功后该账号所有会话失效 */
export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  if (!isMailConfigured()) {
    return fail(503, 'MAIL_NOT_CONFIGURED', '邮件服务尚未配置，无法找回密码');
  }

  const ip = getClientIp(request);
  const ipRate = await forgotIpLimiter.check(`reset:ip:${ip}`);
  if (!ipRate.allowed) {
    return fail(429, 'RATE_LIMITED', `请求过于频繁，请 ${ipRate.retryAfter} 秒后再试`, {
      'Retry-After': String(ipRate.retryAfter),
    });
  }

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = resetPasswordSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_REQUEST',
      `参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  const rate = await resetPasswordLimiter.check(`reset:email:${parsed.data.email}`);
  if (!rate.allowed) {
    return fail(429, 'RATE_LIMITED', `尝试次数过多，请 ${rate.retryAfter} 秒后再试`, {
      'Retry-After': String(rate.retryAfter),
    });
  }

  try {
    await authService.resetPassword(parsed.data);
    return ok({ reset: true });
  } catch (error) {
    return authErrorResponse(error);
  }
}
