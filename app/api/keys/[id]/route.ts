import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { revokeApiKey } from '@/lib/auth/api-keys';
import { fail, guardWrite, logApi, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 吊销 API Key（软删除，保留审计）：立即失效，不可恢复 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ admin: true });
  if (!auth.user) return auth.response;
  // Key 不能吊销其它 Key：防止泄露的 key 把用户踢下线、独占账号
  if (auth.viaApiKey) {
    return fail(403, 'KEY_SCOPE_FORBIDDEN', 'API Key 不能吊销凭证，请用浏览器登录后在设置页操作');
  }

  const { id } = await params;

  try {
    const revoked = await revokeApiKey(auth.user.id, id);
    if (!revoked) {
      return fail(404, 'API_KEY_NOT_FOUND', 'API Key 不存在或已被吊销');
    }
    logApi('api/keys', 'info', 'revoked', { userId: auth.user.id, keyId: id });
    return ok({ revoked: true });
  } catch (error) {
    logApi('api/keys', 'error', 'revoke_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'API_KEY_REVOKE_FAILED', '吊销 API Key 失败，请稍后重试');
  }
}
