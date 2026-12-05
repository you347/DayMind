import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { todayKey } from '@/lib/date';
import { fail, guardWrite, logApi, ok, readJsonBody } from '@/lib/http';
import { dateKeySchema, journalUpsertSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 没有日记时返回的空记录：让前端不必区分 404 与「今天还没写」 */
function emptyEntry(date: string) {
  return {
    date,
    content: '',
    mood: null,
    energy: null,
    updatedAt: new Date().toISOString(),
  };
}

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const rawDate = new URL(request.url).searchParams.get('date') ?? todayKey();
  const parsedDate = dateKeySchema.safeParse(rawDate);
  if (!parsedDate.success) {
    return fail(
      400,
      'INVALID_REQUEST',
      `日期参数不合法：${parsedDate.error.issues[0]?.message ?? '应为 YYYY-MM-DD'}`,
    );
  }
  const date = parsedDate.data;

  try {
    const row = await prisma.journalEntry.findUnique({
      where: { userId_date: { userId: auth.user.id, date } },
    });
    if (!row) return ok({ entry: emptyEntry(date) });

    return ok({
      entry: {
        date: row.date,
        content: row.content,
        mood: row.mood,
        energy: row.energy,
        updatedAt: row.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    logApi('api/journal', 'error', 'load_failed', {
      userId: auth.user.id,
      date,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'DATABASE_ERROR', '日记读取失败，请稍后重试');
  }
}

export async function PUT(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = journalUpsertSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_REQUEST',
      `日记参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  const { date, content, mood, energy } = parsed.data;

  try {
    const row = await prisma.journalEntry.upsert({
      where: { userId_date: { userId: auth.user.id, date } },
      update: { content, mood: mood ?? null, energy: energy ?? null },
      create: { userId: auth.user.id, date, content, mood: mood ?? null, energy: energy ?? null },
    });

    // 只记元信息，日志里不出现日记正文
    logApi('api/journal', 'info', 'saved', {
      userId: auth.user.id,
      date,
      length: content.length,
    });

    return ok({
      entry: {
        date: row.date,
        content: row.content,
        mood: row.mood,
        energy: row.energy,
        updatedAt: row.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    logApi('api/journal', 'error', 'save_failed', {
      userId: auth.user.id,
      date,
      length: content.length,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'JOURNAL_SAVE_FAILED', '日记保存失败，请稍后重试');
  }
}
