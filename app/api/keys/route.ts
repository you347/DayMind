import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { createApiKey, listApiKeys } from '@/lib/auth/api-keys';
import { AppError } from '@/lib/errors';
import { fail, guardWrite, logApi, ok, readJsonBody } from '@/lib/http';
import { apiKeyCreateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 列出当前用户的 API Key（只回前缀，永不回完整 token） */
export async function GET(): Promise<NextResponse> {
  const auth = await requireUser({ admin: true });
  if (!auth.user) return auth.response;
  // Key 不能查看 Key 列表：避免一把泄露的 key 摸清账号下还有哪些凭证
  if (auth.viaApiKey) {
    return fail(403, 'KEY_SCOPE_FORBIDDEN', 'API Key 不能查看凭证列表，请在 DayMind 设置页操作');
  }

  try {
    const keys = await listApiKeys(auth.user.id);
    return ok({ keys });
  } catch (error) {
    logApi('api/keys', 'error', 'list_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'API_KEY_LIST_FAILED', '读取 API Key 失败，请稍后重试');
  }
}

/** 创建 Key：明文 token 只在这次响应里返回一次 */
export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ admin: true });
  if (!auth.user) return auth.response;
  // 禁止「用 Key 签发 Key」：否则只读/泄露的 key 可以自己提权并长期驻留
  if (auth.viaApiKey) {
    return fail(403, 'KEY_SCOPE_FORBIDDEN', 'API Key 不能签发新凭证，请用浏览器登录后在设置页创建');
  }

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = apiKeyCreateSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(400, 'INVALID_API_KEY_NAME', issue?.message ?? 'API Key 名称不合法');
  }

  try {
    const { token, record } = await createApiKey(
      auth.user.id,
      parsed.data.name,
      parsed.data.scope,
    );
    logApi('api/keys', 'info', 'created', {
      userId: auth.user.id,
      keyId: record.id,
      scope: record.scope,
    });
    return ok({ token, key: record });
  } catch (error) {
    if (error instanceof AppError) {
      return fail(error.status, error.code, error.message);
    }
    logApi('api/keys', 'error', 'create_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'API_KEY_CREATE_FAILED', '创建 API Key 失败，请稍后重试');
  }
}
