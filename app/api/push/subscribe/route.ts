import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { fail, guardWrite, ok, readJsonBody } from '@/lib/http';
import { pushSubscriptionSchema, pushUnsubscribeSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 登记当前浏览器的 Web Push 订阅；同一 endpoint 换账号登录时改绑到新用户 */
export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = pushSubscriptionSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(400, 'INVALID_REQUEST', `订阅参数不合法：${issue?.message ?? 'body'}`);
  }

  const { endpoint, keys } = parsed.data;
  const userAgent = request.headers.get('user-agent')?.slice(0, 512) ?? null;
  try {
    await prisma.pushSubscription.upsert({
      where: { endpoint },
      update: { userId: auth.user.id, p256dh: keys.p256dh, auth: keys.auth, userAgent, failureCount: 0 },
      create: { userId: auth.user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent },
    });
    return ok({ subscribed: true });
  } catch {
    return fail(500, 'DATABASE_ERROR', '保存推送订阅失败，请稍后重试');
  }
}

/** 取消当前用户的这个浏览器订阅 */
export async function DELETE(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = pushUnsubscribeSchema.safeParse(body.value);
  if (!parsed.success) {
    return fail(400, 'INVALID_REQUEST', '取消订阅参数不合法');
  }

  try {
    await prisma.pushSubscription.deleteMany({
      where: { userId: auth.user.id, endpoint: parsed.data.endpoint },
    });
    return ok({ subscribed: false });
  } catch {
    return fail(500, 'DATABASE_ERROR', '取消推送订阅失败，请稍后重试');
  }
}
