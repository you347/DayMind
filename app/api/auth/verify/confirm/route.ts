import type { NextResponse } from 'next/server';
import { authErrorResponse, authService, requireUser } from '@/lib/auth';
import { verifyEmailSchema } from '@/lib/auth/credentials';
import { fail, guardWrite, ok, readJsonBody } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 提交邮箱验证码，成功后把账号标记为已验证 */
export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ admin: true });
  if (!auth.user) return auth.response;
  if (auth.viaApiKey) {
    return fail(403, 'KEY_SCOPE_FORBIDDEN', 'API Key 不能执行账号安全操作，请用浏览器登录');
  }

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = verifyEmailSchema.safeParse(body.value);
  if (!parsed.success) {
    return fail(400, 'INVALID_REQUEST', parsed.error.issues[0]?.message ?? '验证码格式不正确');
  }

  try {
    const user = await authService.confirmEmail(auth.user.id, parsed.data.code);
    return ok({ user });
  } catch (error) {
    return authErrorResponse(error);
  }
}
