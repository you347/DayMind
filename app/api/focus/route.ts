import { NextResponse } from 'next/server';
import { focusSessionSchema } from '@/lib/schemas';
import { prisma } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 4 * 1024;

function ok<T>(data: T): NextResponse {
  return NextResponse.json({ ok: true, data });
}

function fail(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ ok: false, error: { code, message } }, { status });
}

/** 记录一条完成的专注会话（完成或中途停止） */
export async function POST(request: Request) {
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return fail(400, 'INVALID_BODY', '无法读取请求内容');
  }
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
    return fail(413, 'BODY_TOO_LARGE', '请求内容过大');
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(400, 'INVALID_JSON', '请求体必须是合法 JSON');
  }

  const parsed = focusSessionSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_REQUEST',
      `请求参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  const { taskId, startedAt, durationMs, completed } = parsed.data;
  try {
    const session = await prisma.focusSession.create({
      data: { taskId, startedAt: new Date(startedAt), durationMs, completed },
    });
    return ok({
      id: session.id,
      taskId,
      startedAt,
      durationMs,
      completed,
    });
  } catch (error) {
    console.error(
      JSON.stringify({ scope: 'api/focus', level: 'error', event: 'create_failed', reason: error instanceof Error ? error.message : 'unknown' }),
    );
    return fail(500, 'DATABASE_ERROR', '专注记录保存失败');
  }
}

/** 读取最近 N 天（默认 28）的专注会话记录 */
export async function GET(request: Request) {
  const daysParam = Number(new URL(request.url).searchParams.get('days') ?? 28);
  const days = Math.min(Math.max(Number.isFinite(daysParam) ? daysParam : 28, 1), 365);
  const since = new Date(Date.now() - days * 86_400_000);

  try {
    const sessions = await prisma.focusSession.findMany({
      where: { startedAt: { gte: since } },
      orderBy: { startedAt: 'asc' },
    });
    return ok(
      sessions.map((session) => ({
        id: session.id,
        taskId: session.taskId,
        startedAt: session.startedAt.toISOString(),
        durationMs: session.durationMs,
        completed: session.completed,
      })),
    );
  } catch (error) {
    console.error(
      JSON.stringify({ scope: 'api/focus', level: 'error', event: 'query_failed', reason: error instanceof Error ? error.message : 'unknown' }),
    );
    return fail(500, 'DATABASE_ERROR', '专注记录读取失败');
  }
}
