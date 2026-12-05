import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { fail, guardWrite, logApi, ok, readJsonBody, withRequestId } from '@/lib/http';
import { dismissNotification } from '@/lib/notifications';
import { createRequestLogger } from '@/lib/observability';
import { notificationUpdateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  const logger = createRequestLogger('api/notifications', request);
  const respond = (response: NextResponse, data?: Record<string, unknown>) => {
    logger.finish(response.status, data);
    return withRequestId(response, logger.requestId);
  };

  const blocked = guardWrite(request);
  if (blocked) return respond(blocked);

  const auth = await requireUser({ write: true });
  if (!auth.user) return respond(auth.response);

  const { id } = await context.params;
  const body = await readJsonBody(request);
  if (!body.valid) return respond(body.response);

  const parsed = notificationUpdateSchema.safeParse(body.value);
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
    const dismissed = await dismissNotification(auth.user.id, id);
    if (!dismissed) {
      return respond(fail(404, 'NOTIFICATION_NOT_FOUND', '通知不存在或已失效'), {
        userId: auth.user.id,
      });
    }
    return respond(ok({ id, read: true }), { userId: auth.user.id, notificationId: id });
  } catch (error) {
    logApi('api/notifications', 'error', 'update_failed', {
      userId: auth.user.id,
      notificationId: id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return respond(fail(500, 'NOTIFICATION_UPDATE_FAILED', '更新通知失败，请稍后重试'), {
      userId: auth.user.id,
    });
  }
}
