import type { NextResponse } from 'next/server';
import { authErrorResponse, authService } from '@/lib/auth';
import { forgotPasswordSchema } from '@/lib/auth/credentials';
import { forgotEmailLimiter, forgotIpLimiter } from '@/lib/auth/rate-limit';
import { fail, getClientIp, guardWrite, ok, readJsonBody } from '@/lib/http';
import { isMailConfigured } from '@/lib/mail/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 请求重置密码验证码。
 * 无论邮箱是否存在都返回同样的成功响应，避免被用来枚举账号。
 */
export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  if (!isMailConfigured()) {
    return fail(503, 'MAIL_NOT_CONFIGURED', '邮件服务尚未配置，无法找回密码');
  }

  const ip = getClientIp(request);
  const ipRate = await forgotIpLimiter.check(`forgot:ip:${ip}`);
  if (!ipRate.allowed) {
    return fail(429, 'RATE_LIMITED', `请求过于频繁，请 ${ipRate.retryAfter} 秒后再试`, {
      'Retry-After': String(ipRate.retryAfter),
    });
  }

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = forgotPasswordSchema.safeParse(body.value);
  if (!parsed.success) {
    return fail(400, 'INVALID_REQUEST', parsed.error.issues[0]?.message ?? '邮箱格式不正确');
  }

  const email = parsed.data.email;
  const emailRate = await forgotEmailLimiter.check(`forgot:email:${email}`);
  if (!emailRate.allowed) {
    return fail(429, 'RATE_LIMITED', `该邮箱请求过于频繁，请 ${emailRate.retryAfter} 秒后再试`, {
      'Retry-After': String(emailRate.retryAfter),
    });
  }

  try {
    await authService.requestPasswordReset(email);
    return ok({ sent: true });
  } catch (error) {
    return authErrorResponse(error);
  }
}
