import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { fail, logApi, ok } from '@/lib/http';
import { buildSnippet, normalizeSearchQuery } from '@/lib/search';
import { searchQuerySchema } from '@/lib/schemas';
import type { HabitColor, Mood, SearchResult } from '@/app/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 每一类最多返回的条数：命令面板一屏能看下的数量 */
const PER_KIND = 5;

/**
 * 全局搜索（命令面板）：在任务、习惯、日记、目标里查找关键词。
 *
 * 只读、按当前账号过滤。关键词由 lib/search 规整，去掉 SQLite LIKE 会当作通配符的字符；
 * contains 在 SQLite 上相当于 LIKE，只有英文字母不区分大小写。
 */
export async function GET(request: Request): Promise<NextResponse> {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const raw = new URL(request.url).searchParams.get('q') ?? '';
  const parsed = searchQuerySchema.safeParse(raw);
  if (!parsed.success) {
    return fail(400, 'INVALID_REQUEST', parsed.error.issues[0]?.message ?? '搜索关键词不合法');
  }
  const query = normalizeSearchQuery(parsed.data);
  if (!query) return fail(400, 'INVALID_REQUEST', '搜索关键词不合法');

  const userId = auth.user.id;
  try {
    // 四类数据在一次事务里并行查询，各自限量
    const [tasks, habits, journal, goals] = await prisma.$transaction([
      prisma.task.findMany({
        where: { userId, OR: [{ title: { contains: query } }, { desc: { contains: query } }] },
        orderBy: [{ date: 'desc' }, { time: 'desc' }],
        take: PER_KIND,
      }),
      prisma.habit.findMany({ where: { userId, name: { contains: query } }, take: PER_KIND }),
      prisma.journalEntry.findMany({
        where: { userId, content: { contains: query } },
        orderBy: { date: 'desc' },
        take: PER_KIND,
      }),
      prisma.goal.findMany({
        where: { userId, OR: [{ title: { contains: query } }, { desc: { contains: query } }] },
        orderBy: { createdAt: 'desc' },
        take: PER_KIND,
      }),
    ]);

    // color / mood 在库里是自由字符串，与 toHabitData、日记接口一样按约定类型直接返回
    const result: SearchResult = {
      tasks: tasks.map((task) => ({
        id: task.id,
        title: task.title,
        date: task.date,
        time: task.time,
        completed: task.completed,
      })),
      habits: habits.map((habit) => ({
        id: habit.id,
        name: habit.name,
        color: habit.color as HabitColor,
      })),
      journal: journal.map((entry) => ({
        date: entry.date,
        mood: entry.mood as Mood | null,
        snippet: buildSnippet(entry.content, query),
      })),
      goals: goals.map((goal) => ({
        id: goal.id,
        title: goal.title,
        status: goal.status === 'done' || goal.status === 'archived' ? goal.status : 'active',
      })),
    };

    return ok(result);
  } catch (error) {
    logApi('api/search', 'error', 'search_failed', {
      userId,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'DATABASE_ERROR', '搜索失败，请稍后重试');
  }
}
