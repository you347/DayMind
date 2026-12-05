import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { todayKey } from '@/lib/date';
import { fail, guardWrite, logApi, ok, readJsonBody } from '@/lib/http';
import { expandOccurrenceDates, type RepeatRule } from '@/lib/repeat';
import { templateApplySchema } from '@/lib/schemas';
import { TEMPLATES, type TemplateTask } from '@/lib/templates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 一次最多铺开 14 天，避免重复任务把日历写爆 */
const MAX_EXPANDED_DAYS = 14;

/** 日期 + 标题（去空格、忽略大小写）作为去重键 */
function taskKey(date: string, title: string): string {
  return `${date}|${title.trim().toLowerCase()}`;
}

function habitKey(name: string): string {
  return name.trim().toLowerCase();
}

export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = templateApplySchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_REQUEST',
      `模板参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  const { id, startDate = todayKey() } = parsed.data;
  const template = TEMPLATES.find((item) => item.id === id);
  if (!template) return fail(404, 'INVALID_REQUEST', '模板不存在');

  try {
    // 先计算所有待写入的「任务 + 日期」，再一次性查询已有任务做去重
    const planned: { task: TemplateTask; date: string }[] = [];
    for (const task of template.tasks) {
      const rule: RepeatRule = task.repeatRule ?? 'none';
      const dates = expandOccurrenceDates(startDate, rule).slice(0, MAX_EXPANDED_DAYS);
      for (const date of dates) planned.push({ task, date });
    }

    const dates = Array.from(new Set(planned.map((item) => item.date)));
    const existingTasks = await prisma.task.findMany({
      where: { userId: auth.user.id, date: { in: dates } },
      select: { date: true, title: true },
    });
    const seenTasks = new Set(existingTasks.map((task) => taskKey(task.date, task.title)));

    let skippedTasks = 0;
    const taskRows = planned.flatMap(({ task, date }) => {
      const key = taskKey(date, task.title);
      if (seenTasks.has(key)) {
        skippedTasks += 1;
        return [];
      }
      seenTasks.add(key);
      return [
        {
          userId: auth.user.id,
          date,
          time: task.time,
          title: task.title,
          desc: task.desc ?? '',
          color: 'blue',
          icon: 'Sparkles',
          priority: task.priority ?? 'medium',
          estimatedMinutes: task.estimatedMinutes ?? null,
          source: 'template',
          repeatRule: task.repeatRule ?? 'none',
          fixed: task.fixed ?? false,
        },
      ];
    });

    const existingHabits = await prisma.habit.findMany({
      where: { userId: auth.user.id },
      select: { name: true },
    });
    const seenHabits = new Set(existingHabits.map((habit) => habitKey(habit.name)));

    let skippedHabits = 0;
    const habitRows = template.habits.flatMap((habit) => {
      const key = habitKey(habit.name);
      if (seenHabits.has(key)) {
        skippedHabits += 1;
        return [];
      }
      seenHabits.add(key);
      return [{ userId: auth.user.id, name: habit.name, icon: habit.icon, color: habit.color }];
    });

    if (taskRows.length > 0 || habitRows.length > 0) {
      await prisma.$transaction(async (tx) => {
        if (taskRows.length > 0) await tx.task.createMany({ data: taskRows });
        if (habitRows.length > 0) await tx.habit.createMany({ data: habitRows });
      });
    }

    const result = {
      createdTasks: taskRows.length,
      createdHabits: habitRows.length,
      skipped: skippedTasks + skippedHabits,
    };
    logApi('api/templates/apply', 'info', 'applied', {
      userId: auth.user.id,
      templateId: template.id,
      ...result,
    });
    return ok(result);
  } catch (error) {
    logApi('api/templates/apply', 'error', 'apply_failed', {
      userId: auth.user.id,
      templateId: template.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'DATABASE_ERROR', '应用模板失败，请稍后重试');
  }
}
