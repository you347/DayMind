import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { fail, guardWrite, logApi, ok, readJsonBody } from '@/lib/http';
import { parseIcs } from '@/lib/ics';
import { icsImportSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** ICS 上限 512KB，JSON 包装后需要更大的读取上限 */
const MAX_IMPORT_BYTES = 640 * 1024;

/** 去重键：同一天 + 同标题（trim 后忽略大小写） */
function dedupeKey(date: string, title: string): string {
  return `${date}|${title.trim().toLowerCase()}`;
}

export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const body = await readJsonBody(request, MAX_IMPORT_BYTES);
  if (!body.valid) return body.response;

  const parsed = icsImportSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_REQUEST',
      `导入参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  const { ics, goalId } = parsed.data;

  let result: ReturnType<typeof parseIcs>;
  try {
    result = parseIcs(ics);
  } catch (error) {
    return fail(
      400,
      'ICS_PARSE_FAILED',
      error instanceof Error ? error.message : '日历文件解析失败',
    );
  }

  const userId = auth.user.id;
  const dates = [...new Set(result.events.map((event) => event.date))];

  try {
    const counts = await prisma.$transaction(async (tx) => {
      const existing = await tx.task.findMany({
        where: { userId, date: { in: dates } },
        select: { date: true, title: true },
      });

      const seen = new Set(existing.map((task) => dedupeKey(task.date, task.title)));
      const rows: Prisma.TaskCreateManyInput[] = [];
      let duplicates = 0;

      for (const event of result.events) {
        const key = dedupeKey(event.date, event.summary);
        if (seen.has(key)) {
          duplicates += 1;
          continue;
        }
        seen.add(key);
        rows.push({
          userId,
          date: event.date,
          time: event.time,
          title: event.summary,
          desc: event.desc,
          estimatedMinutes: event.durationMinutes,
          priority: 'medium',
          source: 'import',
          fixed: false,
          ...(goalId ? { goalId } : {}),
        });
      }

      if (rows.length > 0) {
        await tx.task.createMany({ data: rows });
      }

      return { imported: rows.length, skipped: result.skipped + duplicates };
    });

    logApi('api/calendar/import', 'info', 'import_done', {
      userId,
      imported: counts.imported,
      skipped: counts.skipped,
    });

    return ok(counts);
  } catch (error) {
    logApi('api/calendar/import', 'error', 'import_failed', {
      userId,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'TASK_CREATE_FAILED', '导入日历失败，请稍后重试');
  }
}
