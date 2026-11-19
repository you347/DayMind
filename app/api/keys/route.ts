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
  const auth = await requireUser();
  if (!auth.user) return auth.response;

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

  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = apiKeyCreateSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(400, 'INVALID_API_KEY_NAME', issue?.message ?? 'API Key 名称不合法');
  }

  try {
    const { token, record } = await createApiKey(auth.user.id, parsed.data.name);
    logApi('api/keys', 'info', 'created', { userId: auth.user.id, keyId: record.id });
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
