import type { NextResponse } from 'next/server';
import { authErrorResponse, authService, readSessionToken, requireUser } from '@/lib/auth';
import { changePasswordSchema } from '@/lib/auth/credentials';
import { passwordLimiter } from '@/lib/auth/rate-limit';
import { fail, guardWrite, ok, readJsonBody } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ admin: true });
  if (!auth.user) return auth.response;
  // 账号安全操作只接受浏览器会话：Key 一旦泄露，不能顺手改掉密码把主人锁在门外
  if (auth.viaApiKey) {
    return fail(403, 'KEY_SCOPE_FORBIDDEN', 'API Key 不能执行账号安全操作，请用浏览器登录');
  }

  const rate = await passwordLimiter.check(`password:${auth.user.id}`);
  if (!rate.allowed) {
    return fail(429, 'RATE_LIMITED', `操作过于频繁，请 ${rate.retryAfter} 秒后再试`, {
      'Retry-After': String(rate.retryAfter),
    });
  }

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = changePasswordSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_REQUEST',
      `参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  try {
    const token = await readSessionToken();
    await authService.changePassword(auth.user.id, token, parsed.data);
    return ok({ changed: true });
  } catch (error) {
    return authErrorResponse(error);
  }
}
