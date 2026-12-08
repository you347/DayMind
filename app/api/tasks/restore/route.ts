import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { restoreDeletedTasks } from '@/lib/chat/undo';
import { fail, guardWrite, logApi, ok, readJsonBody } from '@/lib/http';
import { restoreTasksSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 撤销 AI 删除：按聊天里返回的 token 在 10 分钟窗口内恢复任务与子任务 */
export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = restoreTasksSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_TASK',
      `撤销参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  try {
    const result = await restoreDeletedTasks(auth.user.id, parsed.data.tokens);
    if (result.restored === 0) {
      return result.expired > 0
        ? fail(410, 'UNDO_EXPIRED', '撤销窗口已过期，任务无法恢复')
        : fail(404, 'UNDO_NOT_FOUND', '撤销记录不存在或已被使用');
    }
    return ok(result);
  } catch (error) {
    logApi('api/tasks/restore', 'error', 'restore_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'UNDO_FAILED', '恢复任务失败，请稍后重试');
  }
}
