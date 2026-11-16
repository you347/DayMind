import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { aiOutputSchema, chatRequestSchema } from '@/lib/schemas';
import { AiEnv, EnvError, getAiEnv, isLocalUrl } from '@/lib/env';
import { todayKey } from '@/lib/date';
import { prisma } from '@/lib/db';
import { MESSAGE_MEMORY_LIMIT } from '@/lib/constants';
import { formatWeatherForPrompt, getWeatherSummary } from '@/lib/weather';
import { TaskData, ChatReply } from '@/app/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const MAX_BODY_BYTES = 32 * 1024;
const UPSTREAM_TIMEOUT_MS = 30_000;
/** 本地模型推理慢（CPU 上 7B 生成完整计划常需 1-2 分钟），单独放宽 */
const LOCAL_UPSTREAM_TIMEOUT_MS = 120_000;

interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();

function checkRateLimit(key: string): { allowed: boolean; retryAfter: number } {
  const now = Date.now();

  if (buckets.size > 10_000) {
    for (const [bucketKey, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(bucketKey);
    }
  }

  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfter: 0 };
  }

  bucket.count += 1;
  if (bucket.count > RATE_LIMIT_MAX_REQUESTS) {
    return { allowed: false, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfter: 0 };
}

function log(
  level: 'info' | 'warn' | 'error',
  event: string,
  data: Record<string, unknown> = {},
): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    scope: 'api/chat',
    level,
    event,
    ...data,
  });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

function ok<T>(data: T): NextResponse {
  return NextResponse.json({ ok: true, data });
}

function fail(
  status: number,
  code: string,
  message: string,
  headers?: Record<string, string>,
): NextResponse {
  return NextResponse.json({ ok: false, error: { code, message } }, { status, headers });
}

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]?.trim() || 'unknown';
  return request.headers.get('x-real-ip') || 'unknown';
}

class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryable: boolean,
    readonly jsonModeUnsupported: boolean = false,
  ) {
    super(message);
    this.name = 'UpstreamError';
  }
}

interface ChatCompletionResponse {
  choices?: { message?: { content?: unknown } }[];
}

async function callModel(
  env: AiEnv,
  messages: { role: string; content: string }[],
  useJsonMode: boolean,
): Promise<string> {
  const payload: Record<string, unknown> = {
    model: env.AI_MODEL,
    messages,
    temperature: 0.7,
    stream: false,
  };
  if (useJsonMode) payload.response_format = { type: 'json_object' };

  const upstreamTimeout = isLocalUrl(env.AI_API_URL)
    ? LOCAL_UPSTREAM_TIMEOUT_MS
    : UPSTREAM_TIMEOUT_MS;

  let response: Response;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    // 本地 Ollama 不校验 Authorization，只在配置了 Key 时发送
    if (env.AI_API_KEY) headers.Authorization = `Bearer ${env.AI_API_KEY}`;

    response = await fetch(env.AI_API_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(upstreamTimeout),
    });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
    throw new UpstreamError(
      timedOut ? '上游模型请求超时' : '上游模型网络错误',
      0,
      !timedOut,
    );
  }

  const raw = await response.text();

  if (!response.ok) {
    const jsonModeUnsupported =
      response.status === 400 && /response_format|json_object/i.test(raw);
    throw new UpstreamError(
      `上游模型返回 HTTP ${response.status}`,
      response.status,
      response.status >= 500,
      jsonModeUnsupported,
    );
  }

  let data: ChatCompletionResponse;
  try {
    data = JSON.parse(raw) as ChatCompletionResponse;
  } catch {
    throw new UpstreamError('上游返回内容不是 JSON', 0, true);
  }

  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new UpstreamError('上游返回内容为空', 0, true);
  }

  return content;
}

/** 流式调用模型：SSE 逐 token 到达，每收到增量就把累计原文快照回调给调用方 */
async function callModelStream(
  env: AiEnv,
  messages: { role: string; content: string }[],
  useJsonMode: boolean,
  onSnapshot: (raw: string) => void,
  externalSignal?: AbortSignal,
): Promise<string> {
  const payload: Record<string, unknown> = {
    model: env.AI_MODEL,
    messages,
    temperature: 0.7,
    stream: true,
  };
  if (useJsonMode) payload.response_format = { type: 'json_object' };

  const upstreamTimeout = isLocalUrl(env.AI_API_URL)
    ? LOCAL_UPSTREAM_TIMEOUT_MS
    : UPSTREAM_TIMEOUT_MS;
  // 前端断开时同步中止上游，避免本地模型继续空跑
  const timeoutSignal = AbortSignal.timeout(upstreamTimeout);
  const signal = externalSignal ? AbortSignal.any([externalSignal, timeoutSignal]) : timeoutSignal;

  let response: Response;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (env.AI_API_KEY) headers.Authorization = `Bearer ${env.AI_API_KEY}`;

    response = await fetch(env.AI_API_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal,
    });
  } catch (error) {
    if (externalSignal?.aborted) {
      throw new UpstreamError('客户端已断开', 0, false);
    }
    const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
    throw new UpstreamError(
      timedOut ? '上游模型请求超时' : '上游模型网络错误',
      0,
      !timedOut,
    );
  }

  if (!response.ok || !response.body) {
    const raw = await response.text().catch(() => '');
    const jsonModeUnsupported =
      response.status === 400 && /response_format|json_object/i.test(raw);
    throw new UpstreamError(
      `上游模型返回 HTTP ${response.status}`,
      response.status,
      response.status >= 500,
      jsonModeUnsupported,
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newlineIndex = buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);
      newlineIndex = buffer.indexOf('\n');

      if (!line.startsWith('data:')) continue;
      const payloadText = line.slice(5).trim();
      if (!payloadText || payloadText === '[DONE]') continue;

      try {
        const chunk = JSON.parse(payloadText) as {
          choices?: { delta?: { content?: unknown } }[];
        };
        const delta = chunk.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta) {
          content += delta;
          onSnapshot(content);
        }
      } catch {
        // 单行解析失败不影响后续流
      }
    }
  }

  if (!content.trim()) {
    throw new UpstreamError('上游返回内容为空', 0, true);
  }
  return content;
}

function buildSystemPrompt(
  today: string,
  preferences: { tone: number; detailed: boolean } | undefined,
  planDate: string,
): string {
  const tone = preferences?.tone ?? 35;
  const detailed = preferences?.detailed ?? false;
  const planLimit = detailed ? 8 : 4;
  const toneRule =
    tone < 50
      ? '语气温柔、共情，先照顾用户感受，再给建议。'
      : '语气理性、克制，直接给结论和可执行步骤。';
  const detailRule = detailed
    ? '每条 desc 可写 1-2 句具体做法（不超过 40 字），任务数上限 8 个。'
    : '每条 desc 只写一句话（不超过 25 字），任务数上限 4 个。';

  return `你是 DayMind，一个温柔、简洁的治愈系日程助手。

你必须只输出一个合法的 JSON 对象（不要 Markdown 代码块、不要在 JSON 之外输出任何字符），结构如下：
{
  "reply": "给用户看的中文回复，温暖、简短（不超过 120 字）",
  "plan": null 或 [
    {
      "time": "HH:mm（24 小时制）",
      "title": "任务名称（不超过 20 字）",
      "desc": "一句话说明",
      "color": "blue | purple | slate",
      "icon": "Briefcase | Sparkles | Coffee | Activity",
      "duration": "例如 30 分钟",
      "location": "可选地点",
      "priority": "low | medium | high",
      "estimatedMinutes": 30,
      "reminderAt": null
    }
  ],
  "meta": null 或 { "mood": "happy | sad | anxious | tired | focused | peaceful", "energy": 0-100 的整数 }
}

规则：
1. 今天的日期是 ${today}；本次计划的目标日期是 ${planDate}，plan 中的任务都安排在 ${planDate}，最多 ${planLimit} 个，按时间从早到晚排序。
2. 只有用户明确要求制定/调整计划，或明显需要被安排一天时才输出 plan；否则 plan 为 null。
3. 每次都必须输出 meta，用来记录用户此刻的情绪与能量。
4. ${toneRule}
5. ${detailRule}
6. 参考历史对话理解用户的长期偏好与约束，但不要重复问已经回答过的信息。
7. 不要输出 JSON 之外的任何字符。`;
}

/** 晚间复盘模式：基于当日执行数据做总结，不产出计划 */
function buildReviewSystemPrompt(
  today: string,
  dataSummary: string,
  preferences: { tone: number; detailed: boolean } | undefined,
): string {
  const tone = preferences?.tone ?? 35;
  const toneRule =
    tone < 50
      ? '语气温柔、共情，先肯定用户的努力，再轻声给出建议。'
      : '语气理性、克制，直接给出复盘结论和明天最值得做的一件事。';

  return `你是 DayMind，一个温柔、简洁的治愈系日程助手。

用户想让你做一次晚间复盘。以下是今天（${today}）的执行数据：
${dataSummary}

你必须只输出一个合法的 JSON 对象（不要 Markdown 代码块、不要在 JSON 之外输出任何字符），结构如下：
{
  "reply": "复盘文本：先肯定完成的部分，再温和提到未完成的部分，最后给 1-2 条明天的小建议，不超过 160 字",
  "plan": null,
  "meta": { "mood": "happy | sad | anxious | tired | focused | peaceful", "energy": 0-100 的整数 }
}

规则：
1. plan 必须为 null，复盘不生成或修改任何计划。
2. 依据数据说话：完成得好就真诚夸奖，完成得少也不指责，关注感受与节奏。
3. 每次都必须输出 meta，记录用户此刻的情绪与能量。
4. ${toneRule}
5. 不要输出 JSON 之外的任何字符。`;
}

function extractJsonObject(text: string): unknown | null {
  let candidate = text.trim();

  const fenced = candidate.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) candidate = fenced[1].trim();

  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** 数据落库失败不应阻断聊天，只记录日志 */
async function safePersist(event: string, task: () => Promise<unknown>): Promise<void> {
  try {
    await task();
  } catch (error) {
    log('error', event, { reason: error instanceof Error ? error.message : 'unknown' });
  }
}

/** 给增强信息设置等待上限，超时返回 null，不拖慢主流程 */
async function withTimeout<T>(promise: Promise<T | null>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function persistUserMessage(content: string): Promise<void> {
  const latest = await prisma.chatMessage.findFirst({ orderBy: { createdAt: 'desc' } });
  if (latest?.role === 'user' && latest.content === content) return;
  await prisma.chatMessage.create({ data: { role: 'user', content } });
}

/** 从数据库读取最近对话作为模型记忆，避免客户端每次重复携带全部历史 */
async function loadMemoryMessages(): Promise<{ role: 'user' | 'assistant'; content: string }[]> {
  const rows = await prisma.chatMessage.findMany({
    orderBy: { createdAt: 'desc' },
    take: MESSAGE_MEMORY_LIMIT,
  });
  return rows.reverse().map((row) => ({
    role: row.role === 'ai' ? 'assistant' : 'user',
    content: row.content,
  }));
}

async function persistAssistantMessage(content: string, showTasks: boolean): Promise<void> {
  await prisma.chatMessage.create({ data: { role: 'ai', content, showTasks } });
}

async function persistMeta(meta: { mood: string; energy: number }): Promise<void> {
  await prisma.preference.upsert({
    where: { id: 'default' },
    update: { mood: meta.mood, energy: meta.energy },
    create: { id: 'default', mood: meta.mood, energy: meta.energy },
  });
  // 追加历史记录，供数据洞察生成心情/能量趋势
  await prisma.moodLog.create({ data: { mood: meta.mood, energy: meta.energy } });
}

/** 复盘模式：汇总某天的任务与专注数据（查询失败由调用方兜底） */
async function loadTodayDataSummary(today: string): Promise<string> {
  const dayStart = new Date(`${today}T00:00:00`);
  const [dayTasks, sessions] = await Promise.all([
    prisma.task.findMany({
      where: { date: today },
      orderBy: { time: 'asc' },
    }),
    prisma.focusSession.findMany({
      where: {
        startedAt: { gte: dayStart, lt: new Date(dayStart.getTime() + 86_400_000) },
      },
    }),
  ]);
  const focusMinutes = Math.round(sessions.reduce((sum, s) => sum + s.durationMs, 0) / 60_000);

  if (dayTasks.length === 0 && sessions.length === 0) {
    return '今天没有安排任务，也没有专注记录。';
  }

  const lines = [`共 ${dayTasks.length} 项任务，完成 ${dayTasks.filter((task) => task.completed).length} 项。`];
  const done = dayTasks.filter((task) => task.completed);
  if (done.length > 0) {
    lines.push(`已完成：${done.map((task) => `${task.time} ${task.title}`).join('、')}。`);
  }
  const pending = dayTasks.filter((task) => !task.completed);
  if (pending.length > 0) {
    lines.push(`未完成：${pending.map((task) => `${task.time} ${task.title}`).join('、')}。`);
  }
  lines.push(`专注 ${focusMinutes} 分钟（${sessions.length} 次）。`);
  return lines.join('\n');
}

/** 用新计划替换目标日期的任务，并保留数据库中生成的 id */
async function persistPlan(plan: TaskData[], planDate: string): Promise<TaskData[]> {
  const operations = [
    // 只替换当天的普通任务，重复任务的单次条目保留，避免重新规划时被清空
    prisma.task.deleteMany({ where: { date: planDate, repeatRule: 'none' } }),
    ...plan.map((task) =>
      prisma.task.create({
        data: {
          id: task.id,
          date: planDate,
          time: task.time,
          title: task.title,
          desc: task.desc,
          color: task.color,
          icon: task.icon,
          duration: task.duration ?? null,
          location: task.location ?? null,
          completed: false,
          priority: task.priority ?? 'medium',
          estimatedMinutes: task.estimatedMinutes ?? null,
          reminderAt: task.reminderAt ?? null,
          source: 'ai',
        },
      }),
    ),
  ];

  await prisma.$transaction(operations);
  return plan;
}

const FALLBACK_INVALID_REPLY =
  '我收到了你的消息，但这次生成计划时格式出了点问题。当前计划保持不变，请再试一次 🌸';

/**
 * 校验模型完整输出并落库，返回最终给客户端的数据。
 * 解析/校验失败时不清空已有任务，只返回兜底文案（planApplied=false）。
 */
async function buildChatResult(
  content: string,
  planDate: string,
  context: { startedAt: number; attempt: number },
  allowPlan = true,
): Promise<ChatReply> {
  const json = extractJsonObject(content);
  if (json === null) {
    log('warn', 'invalid_ai_output', { reason: 'not_json', attempt: context.attempt });
    await safePersist('persist_reply_failed', () =>
      persistAssistantMessage(FALLBACK_INVALID_REPLY, false),
    );
    return { reply: FALLBACK_INVALID_REPLY, plan: null, meta: null, planApplied: false };
  }

  const validated = aiOutputSchema.safeParse(json);
  if (!validated.success) {
    log('warn', 'invalid_ai_output', {
      reason: 'schema_mismatch',
      issues: validated.error.issues
        .slice(0, 3)
        .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`),
      attempt: context.attempt,
    });
    await safePersist('persist_reply_failed', () =>
      persistAssistantMessage(FALLBACK_INVALID_REPLY, false),
    );
    return { reply: FALLBACK_INVALID_REPLY, plan: null, meta: null, planApplied: false };
  }

  const output = validated.data;
  // 复盘模式不产出计划：即使模型越权输出了 plan 也直接忽略
  const plan: TaskData[] | null =
    allowPlan && output.plan && output.plan.length > 0
      ? output.plan.map((task) => ({
          id: randomUUID(),
          // 计划刚落库，createdAt 取当前时间即可作为分段提醒的计时起点
          createdAt: new Date().toISOString(),
          date: planDate,
          time: task.time,
          title: task.title,
          desc: task.desc,
          color: task.color,
          icon: task.icon,
          duration: task.duration,
          location: task.location,
          completed: false,
          priority: task.priority,
          estimatedMinutes: task.estimatedMinutes,
          reminderAt: task.reminderAt ?? null,
          source: 'ai' as const,
        }))
      : null;

  // qwen 偶发输出空白回复，展示时兜底为固定文案
  const reply = output.reply.trim() || '我收到了你的消息，但这次没能组织好语言，请再试一次 🌸';
  if (plan) {
    await safePersist('persist_plan_failed', () => persistPlan(plan, planDate));
  }
  await safePersist('persist_reply_failed', () => persistAssistantMessage(reply, Boolean(plan)));
  if (output.meta) {
    await safePersist('persist_meta_failed', () => persistMeta(output.meta!));
  }

  log('info', 'success', {
    latencyMs: Date.now() - context.startedAt,
    attempt: context.attempt,
    planDate,
    planSize: plan?.length ?? 0,
    hasMeta: Boolean(output.meta),
  });

  return {
    reply,
    plan,
    meta: output.meta ?? null,
    planApplied: Boolean(plan),
  };
}

/** 流式路径：SSE 下发 delta 快照逐字上屏，完整 JSON 到齐后统一校验落库并发 final 事件 */
function streamChatResponse(
  env: AiEnv,
  messages: { role: string; content: string }[],
  planDate: string,
  context: { startedAt: number },
  allowPlan = true,
  clientSignal?: AbortSignal,
): Response {
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: Record<string, unknown>) => {
        if (clientSignal?.aborted) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          // 控制器已关闭，忽略即可
        }
      };

      let raw: string | null = null;
      let lastError: UpstreamError | null = null;
      let usedAttempt = 0;
      let deltaSent = false;

      try {
        const maxAttempts = 2;
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
          usedAttempt = attempt;
          const useJsonMode = !lastError?.jsonModeUnsupported;
          try {
            raw = await callModelStream(env, messages, useJsonMode, (snapshot) => {
              if (!deltaSent) {
                deltaSent = true;
                log('info', 'stream_started', { attempt });
              }
              send({ type: 'delta', text: snapshot });
            }, clientSignal);
            break;
          } catch (error) {
            lastError =
              error instanceof UpstreamError
                ? error
                : new UpstreamError('未知上游错误', 0, false);
            // 已上屏的内容无法撤回，中途失败只能结束本次请求
            const canRetry =
              !deltaSent &&
              attempt < maxAttempts &&
              (lastError.retryable || lastError.jsonModeUnsupported);
            log('warn', 'upstream_failed', {
              attempt,
              status: lastError.status,
              reason: lastError.message,
              willRetry: canRetry,
              streamed: deltaSent,
            });
            if (!canRetry) break;
          }
        }

        if (!raw) {
          if (clientSignal?.aborted) {
            // 客户端主动断开，不算服务端错误
            log('info', 'client_aborted', { latencyMs: Date.now() - context.startedAt });
            return;
          }
          log('error', 'upstream_exhausted', {
            reason: lastError?.message ?? 'unknown',
            status: lastError?.status ?? 0,
            latencyMs: Date.now() - context.startedAt,
            streamed: deltaSent,
          });
          send({ type: 'error', message: 'AI 服务暂时不可用，请稍后重试' });
          return;
        }

        const result = await buildChatResult(raw, planDate, {
          startedAt: context.startedAt,
          attempt: usedAttempt,
        }, allowPlan);
        send({ type: 'final', data: result });
      } catch (error) {
        log('error', 'stream_failed', {
          reason: error instanceof Error ? error.message : 'unknown',
        });
        send({ type: 'error', message: 'AI 服务暂时不可用，请稍后重试' });
      } finally {
        try {
          controller.close();
        } catch {
          // 流已被取消时关闭会抛错
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const ip = getClientIp(request);

  const rate = checkRateLimit(ip);
  if (!rate.allowed) {
    log('warn', 'rate_limited', { ip, retryAfter: rate.retryAfter });
    return fail(429, 'RATE_LIMITED', `请求过于频繁，请 ${rate.retryAfter} 秒后再试`, {
      'Retry-After': String(rate.retryAfter),
    });
  }

  let env: AiEnv;
  try {
    env = getAiEnv();
  } catch (error) {
    const detail = error instanceof EnvError ? error.message : '环境变量校验失败';
    log('error', 'config_error', { detail });
    return fail(500, 'SERVER_MISCONFIGURED', 'AI 服务尚未配置，请检查服务端环境变量');
  }

  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return fail(413, 'BODY_TOO_LARGE', '请求内容过大');
  }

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

  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    log('warn', 'invalid_request', { issue: issue?.message });
    return fail(
      400,
      'INVALID_REQUEST',
      `请求参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  const today = parsed.data.localDate ?? todayKey();
  const planDate = parsed.data.targetDate ?? today;
  const preferences = parsed.data.preferences ?? { tone: 35, detailed: false };
  const mode = parsed.data.mode ?? 'plan';

  // 先把当前用户消息落库，再用最近对话作为模型记忆
  const lastUser = [...parsed.data.messages].reverse().find((message) => message.role === 'user');
  let modelHistory = parsed.data.messages;
  if (lastUser) {
    await safePersist('persist_user_failed', () => persistUserMessage(lastUser.content));
    const memory = await loadMemoryMessages().catch(() => []);
    if (memory.length > 0) modelHistory = memory;
  }

  let systemPrompt: string;
  if (mode === 'review') {
    const dataSummary = await loadTodayDataSummary(today).catch(() => '今天暂无可统计的数据。');
    systemPrompt = buildReviewSystemPrompt(today, dataSummary, preferences);
  } else {
    systemPrompt = buildSystemPrompt(today, preferences, planDate);
    // 天气是增强信息：拉取失败或过慢时直接省略该段，绝不影响规划主流程
    const preference = await prisma.preference
      .findUnique({ where: { id: 'default' } })
      .catch(() => null);
    const weather = await withTimeout(
      getWeatherSummary(preference?.city ?? '').catch(() => null),
      2_500,
    );
    const weatherTip = weather ? formatWeatherForPrompt(weather, planDate) : '';
    if (weatherTip) {
      systemPrompt += `\n\n天气参考（${planDate}）：${weatherTip}
安排任务时请考虑天气：降雨、降雪或极端温度时优先室内、轻装出行的安排，并在 reply 里自然提一句天气对计划的影响。`;
    }
  }

  const messages = [
    { role: 'system', content: systemPrompt },
    ...modelHistory,
  ];

  // 流式请求走 SSE 路径（逐字上屏，完整 JSON 到齐后统一校验落库）
  if (parsed.data.stream === true) {
    return streamChatResponse(
      env,
      messages,
      planDate,
      { startedAt },
      mode !== 'review',
      request.signal,
    );
  }

  const maxAttempts = 2;
  let content: string | null = null;
  let lastError: UpstreamError | null = null;
  let usedAttempt = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    usedAttempt = attempt;
    // 若上游明确不支持 response_format，则下一次改用普通文本模式
    const useJsonMode = !lastError?.jsonModeUnsupported;
    try {
      content = await callModel(env, messages, useJsonMode);
      break;
    } catch (error) {
      lastError =
        error instanceof UpstreamError
          ? error
          : new UpstreamError('未知上游错误', 0, false);
      const canRetry =
        attempt < maxAttempts && (lastError.retryable || lastError.jsonModeUnsupported);
      log('warn', 'upstream_failed', {
        attempt,
        status: lastError.status,
        reason: lastError.message,
        willRetry: canRetry,
      });
      if (!canRetry) break;
    }
  }

  if (!content) {
    log('error', 'upstream_exhausted', {
      reason: lastError?.message ?? 'unknown',
      status: lastError?.status ?? 0,
      latencyMs: Date.now() - startedAt,
    });
    return fail(502, 'UPSTREAM_ERROR', 'AI 服务暂时不可用，请稍后重试');
  }

  const result = await buildChatResult(
    content,
    planDate,
    { startedAt, attempt: usedAttempt },
    mode !== 'review',
  );
  return ok(result);
}
