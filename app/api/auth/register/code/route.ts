import type { NextResponse } from 'next/server';
import { authErrorResponse, authService } from '@/lib/auth';
import { registerCodeSchema } from '@/lib/auth/credentials';
import { registerCodeEmailLimiter, registerCodeIpLimiter } from '@/lib/auth/rate-limit';
import { fail, getClientIp, guardWrite, ok, readJsonBody } from '@/lib/http';
import { isMailConfigured } from '@/lib/mail/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 注册第一步：给邮箱发验证码。
 *
 * 注册表单要求「账号 + 密码 + 邮箱 + 验证码」，此时账号还不存在，
 * 因此这是唯一一个不需要会话的验证码接口，靠邮箱与 IP 双重限流兜底。
 */
export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  if (!isMailConfigured()) {
    return fail(503, 'MAIL_NOT_CONFIGURED', '邮件服务尚未配置，无法发送验证码');
  }

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = registerCodeSchema.safeParse(body.value);
  if (!parsed.success) {
    return fail(400, 'INVALID_REQUEST', parsed.error.issues[0]?.message ?? '邮箱格式不正确');
  }

  const { email, username } = parsed.data;
  const ip = getClientIp(request);

  const ipRate = await registerCodeIpLimiter.check(`register-code:ip:${ip}`);
  if (!ipRate.allowed) {
    return fail(
      429,
      'RATE_LIMITED',
      `发送过于频繁，请 ${Math.ceil(ipRate.retryAfter / 60)} 分钟后再试`,
      { 'Retry-After': String(ipRate.retryAfter) },
    );
  }

  const emailRate = await registerCodeEmailLimiter.check(`register-code:email:${email}`);
  if (!emailRate.allowed) {
    return fail(
      429,
      'RATE_LIMITED',
      `该邮箱发送过于频繁，请 ${Math.ceil(emailRate.retryAfter / 60)} 分钟后再试`,
      { 'Retry-After': String(emailRate.retryAfter) },
    );
  }

  try {
    await authService.requestRegistrationCode(email, username);
    return ok({ sent: true, email });
  } catch (error) {
    return authErrorResponse(error);
  }
}
