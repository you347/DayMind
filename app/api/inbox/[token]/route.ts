import { NextResponse } from 'next/server';
import { todayKey, toTimeKey } from '@/lib/date';
import { TASK_WITH_SUBTASKS_INCLUDE, prisma } from '@/lib/db';
import { fail, getClientIp, guardWrite, ok, readJsonBody, withRequestId } from '@/lib/http';
import { toTaskData } from '@/lib/mappers';
import { createRequestLogger } from '@/lib/observability';
import { createRateLimiter } from '@/lib/rate-limit';
import { inboxCaptureSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 公开写接口：按 IP 限流，防止链接被转发后被人当免费写入端刷库 */
const captureLimiter = createRateLimiter({ windowMs: 60_000, max: 30 });

type RouteContext = { params: Promise<{ token: string }> };

/** 无会话捕获：token 就是凭证，只能落到它所属账号的当天清单里 */
export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  const logger = createRequestLogger('api/inbox', request);
  const respond = (response: NextResponse, data?: Record<string, unknown>) => {
    logger.finish(response.status, data);
    return withRequestId(response, logger.requestId);
  };

  const blocked = guardWrite(request);
  if (blocked) return respond(blocked);

  const rate = await captureLimiter.check(`inbox:${getClientIp(request)}`);
  if (!rate.allowed) {
    return respond(
      fail(429, 'RATE_LIMITED', '提交太频繁了，请过一分钟再试', {
        'Retry-After': String(rate.retryAfter),
      }),
    );
  }

  const { token } = await context.params;
  // 格式错与不存在统一按无效处理，避免用错误文案探测令牌是否存在
  const owner = token
    ? await prisma.user.findUnique({ where: { inboxToken: token }, select: { id: true } })
    : null;
  if (!owner) {
    return respond(fail(404, 'INBOX_TOKEN_INVALID', '这个链接已失效，请在 DayMind 设置页重新生成'));
  }

  const body = await readJsonBody(request, 8 * 1024);
  if (!body.valid) return respond(body.response, { userId: owner.id });

  const parsed = inboxCaptureSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return respond(
      fail(
        400,
        'INVALID_TASK',
        `提交内容不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
      ),
      { userId: owner.id },
    );
  }

  const date = parsed.data.date ?? todayKey();
  const time = parsed.data.time ?? toTimeKey(new Date());

  try {
    const task = await prisma.task.create({
      data: {
        userId: owner.id,
        date,
        time,
        title: parsed.data.title,
        desc: '',
        color: 'blue',
        icon: 'Sparkles',
        priority: 'medium',
        source: 'user',
        fixed: false,
      },
      include: TASK_WITH_SUBTASKS_INCLUDE,
    });

    // 只记归属与日期：捕获内容属于用户隐私，标题不进日志
    logger.log('info', 'captured', { userId: owner.id, date });
    return respond(ok({ task: toTaskData(task) }), { userId: owner.id, date });
  } catch (error) {
    logger.log('error', 'capture_failed', {
      userId: owner.id,
      date,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return respond(fail(500, 'TASK_CREATE_FAILED', '加入 DayMind 失败，请稍后重试'), {
      userId: owner.id,
    });
  }
}
