import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { fail, guardWrite, logApi, ok, readJsonBody } from '@/lib/http';
import { preferenceUpdateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = preferenceUpdateSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_PREFERENCES',
      `偏好参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  try {
    const userId = auth.user.id;
    const preference = await prisma.$transaction(async (tx) => {
      const updated = await tx.preference.upsert({
        where: { userId },
        update: parsed.data,
        create: { userId, ...parsed.data },
      });
      // 昵称同时写回 User，避免账号信息与偏好里的展示名各说各话
      if (parsed.data.displayName) {
        await tx.user.update({
          where: { id: userId },
          data: { displayName: parsed.data.displayName },
        });
      }
      return updated;
    });

    return ok({
      displayName: preference.displayName,
      tone: preference.tone,
      detailed: preference.detailed,
      energy: preference.energy,
      mood: preference.mood,
      reminderSound: preference.reminderSound,
      city: preference.city,
      latitude: preference.latitude,
      longitude: preference.longitude,
    });
  } catch (error) {
    logApi('api/preferences', 'error', 'update_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'PREFERENCES_UPDATE_FAILED', '保存偏好失败，请稍后重试');
  }
}
