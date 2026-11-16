import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { fail, logApi, ok, readJsonBody } from '@/lib/http';
import { preferenceUpdateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(request: Request): Promise<NextResponse> {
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
    const preference = await prisma.preference.upsert({
      where: { id: 'default' },
      update: parsed.data,
      create: { id: 'default', ...parsed.data },
    });

    return ok({
      displayName: preference.displayName,
      tone: preference.tone,
      detailed: preference.detailed,
      energy: preference.energy,
      mood: preference.mood,
      reminderSound: preference.reminderSound,
      city: preference.city,
    });
  } catch (error) {
    logApi('api/preferences', 'error', 'update_failed', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'PREFERENCES_UPDATE_FAILED', '保存偏好失败，请稍后重试');
  }
}
