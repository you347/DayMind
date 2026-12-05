import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { fail, guardWrite, logApi, ok, readJsonBody, withRequestId } from '@/lib/http';
import {
  createNotification,
  listNotificationCenter,
  markAllNotificationsRead,
} from '@/lib/notifications';
import { createRequestLogger } from '@/lib/observability';
import { notificationCreateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 通知中心列表：最近 30 条，带 read 状态 */
export async function GET(): Promise<NextResponse> {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  try {
    const notifications = await listNotificationCenter(auth.user.id);
    return ok({ notifications });
  } catch (error) {
    logApi('api/notifications', 'error', 'list_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'STATE_LOAD_FAILED', '读取通知失败，请稍后重试');
  }
}

/** 全部标记已读：{ readAll: true } */
export async function PATCH(request: Request): Promise<NextResponse> {
  const logger = createRequestLogger('api/notifications', request);
  const respond = (response: NextResponse, data?: Record<string, unknown>) => {
    logger.finish(response.status, data);
    return withRequestId(response, logger.requestId);
  };

  const blocked = guardWrite(request);
  if (blocked) return respond(blocked);

  const auth = await requireUser({ write: true });
  if (!auth.user) return respond(auth.response);

  const body = await readJsonBody(request);
  if (!body.valid) return respond(body.response);

  const readAll =
    typeof body.value === 'object' &&
    body.value !== null &&
    (body.value as { readAll?: unknown }).readAll === true;
  if (!readAll) {
    return respond(fail(400, 'INVALID_NOTIFICATION', '通知参数不合法：需要 readAll: true'), {
      userId: auth.user.id,
    });
  }

  try {
    const updated = await markAllNotificationsRead(auth.user.id);
    return respond(ok({ updated }), { userId: auth.user.id, updated });
  } catch (error) {
    logApi('api/notifications', 'error', 'mark_all_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return respond(fail(500, 'NOTIFICATION_UPDATE_FAILED', '更新通知失败，请稍后重试'), {
      userId: auth.user.id,
    });
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const logger = createRequestLogger('api/notifications', request);
  const respond = (response: NextResponse, data?: Record<string, unknown>) => {
    logger.finish(response.status, data);
    return withRequestId(response, logger.requestId);
  };

  const blocked = guardWrite(request);
  if (blocked) return respond(blocked);

  const auth = await requireUser({ write: true });
  if (!auth.user) return respond(auth.response);

  const body = await readJsonBody(request);
  if (!body.valid) return respond(body.response);

  const parsed = notificationCreateSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return respond(
      fail(
        400,
        'INVALID_NOTIFICATION',
        `通知参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
      ),
      { userId: auth.user.id },
    );
  }

  try {
    const notification = await createNotification(auth.user.id, parsed.data);
    return respond(ok(notification), { userId: auth.user.id, notificationId: notification.id });
  } catch (error) {
    logApi('api/notifications', 'error', 'create_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return respond(fail(500, 'NOTIFICATION_CREATE_FAILED', '创建通知失败，请稍后重试'), {
      userId: auth.user.id,
    });
  }
}
