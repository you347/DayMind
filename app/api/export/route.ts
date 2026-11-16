import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { logApi } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 全量数据导出：一次读出所有表，生成 JSON 备份文件（不走统一 envelope，直接下载） */
export async function GET(): Promise<NextResponse> {
  try {
    const [tasks, habits, focusSessions, moodLogs, chatMessages, preferences] = await Promise.all([
      prisma.task.findMany({
        include: { subtasks: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] } },
        orderBy: [{ date: 'asc' }, { time: 'asc' }],
      }),
      prisma.habit.findMany({
        include: { checks: { orderBy: { date: 'asc' } } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.focusSession.findMany({ orderBy: { startedAt: 'asc' } }),
      prisma.moodLog.findMany({ orderBy: { createdAt: 'asc' } }),
      prisma.chatMessage.findMany({ orderBy: { createdAt: 'asc' } }),
      prisma.preference.findUnique({ where: { id: 'default' } }),
    ]);

    const payload = {
      app: 'DayMind',
      version: 1,
      exportedAt: new Date().toISOString(),
      counts: {
        tasks: tasks.length,
        habits: habits.length,
        focusSessions: focusSessions.length,
        moodLogs: moodLogs.length,
        chatMessages: chatMessages.length,
      },
      tasks,
      habits,
      focusSessions,
      moodLogs,
      chatMessages,
      preferences,
    };

    const filename = `daymind-backup-${new Date().toISOString().slice(0, 10)}.json`;
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    logApi('api/export', 'error', 'export_failed', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return NextResponse.json(
      { ok: false, error: { code: 'EXPORT_FAILED', message: '导出数据失败，请稍后重试' } },
      { status: 500 },
    );
  }
}
