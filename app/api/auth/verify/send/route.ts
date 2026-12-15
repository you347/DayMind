import type { NextResponse } from 'next/server';
import { authErrorResponse, authService, requireUser } from '@/lib/auth';
import { verifyEmailLimiter } from '@/lib/auth/rate-limit';
import { fail, guardWrite, ok } from '@/lib/http';
import { isMailConfigured } from '@/lib/mail/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 给当前登录账号发送邮箱验证码 */
export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ admin: true });
  if (!auth.user) return auth.response;
  if (auth.viaApiKey) {
    return fail(403, 'KEY_SCOPE_FORBIDDEN', 'API Key 不能执行账号安全操作，请用浏览器登录');
  }

  // 已验证的账号不必占用发送配额（限流比业务校验更早生效）
  if (auth.user.emailVerified) {
    return fail(409, 'ALREADY_VERIFIED', '邮箱已经验证过了');
  }

  if (!isMailConfigured()) {
    return fail(503, 'MAIL_NOT_CONFIGURED', '邮件服务尚未配置，无法发送验证码');
  }

  const rate = await verifyEmailLimiter.check(`verify:${auth.user.id}`);
  if (!rate.allowed) {
    return fail(429, 'RATE_LIMITED', `发送过于频繁，请 ${rate.retryAfter} 分钟后再试`, {
      'Retry-After': String(rate.retryAfter * 60),
    });
  }

  try {
    await authService.requestEmailVerification(auth.user);
    return ok({ sent: true, email: auth.user.email });
  } catch (error) {
    return authErrorResponse(error);
  }
}
