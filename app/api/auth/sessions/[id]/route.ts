import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { hashSessionToken, readSessionToken } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { fail, guardWrite, logApi, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SESSION_ID_PATTERN = /^[0-9a-f]{16}$/;

type RouteContext = { params: Promise<{ id: string }> };

/** 撤销指定设备会话；不允许撤销当前正在使用的会话（应走退出登录）。 */
export async function DELETE(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const { id } = await context.params;
  if (!SESSION_ID_PATTERN.test(id)) {
    return fail(404, 'SESSION_NOT_FOUND', '会话不存在或已被撤销');
  }

  try {
    const token = await readSessionToken();
    const currentHash = token ? hashSessionToken(token) : null;

    const session = await prisma.session.findFirst({
      where: { userId: auth.user.id, tokenHash: { startsWith: id } },
    });
    if (!session) {
      return fail(404, 'SESSION_NOT_FOUND', '会话不存在或已被撤销');
    }
    if (currentHash !== null && session.tokenHash === currentHash) {
      return fail(
        400,
        'SESSION_CURRENT_CANNOT_REVOKE',
        '不能撤销当前正在使用的会话，请使用退出登录',
      );
    }

    await prisma.session.delete({ where: { tokenHash: session.tokenHash } });
    logApi('api/auth/sessions', 'info', 'revoked', {
      userId: auth.user.id,
      sessionId: id,
    });
    return ok({ revoked: true });
  } catch (error) {
    logApi('api/auth/sessions', 'error', 'revoke_failed', {
      userId: auth.user.id,
      sessionId: id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'SESSION_REVOKE_FAILED', '撤销会话失败，请稍后重试');
  }
}