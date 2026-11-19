import { randomUUID } from 'node:crypto';
import { requireUser } from '@/lib/auth';
import { AiHabit, AiOp, aiOutputSchema, chatRequestSchema } from '@/lib/schemas';
import { expandOccurrenceDates, REPEAT_LABEL } from '@/lib/repeat';
import { AiEnv, EnvError, getAiEnv, isLocalUrl } from '@/lib/env';
import { recentDateKeys, todayKey, toDateKey, toTimeKey, weekdayLabel } from '@/lib/date';
import { prisma } from '@/lib/db';
import { MESSAGE_MEMORY_LIMIT } from '@/lib/constants';
import { formatWeatherForPrompt, getWeatherSummary } from '@/lib/weather';
import { toErrorResponse } from '@/lib/errors';
import { fail, getClientIp, guardWrite, ok, readJsonBody, withRequestId } from '@/lib/http';
import { createRequestLogger, type RequestLogger } from '@/lib/observability';
import { createRateLimiter } from '@/lib/rate-limit';
import { TaskData, ChatReply } from '@/app/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const UPSTREAM_TIMEOUT_MS = 30_000;
/** 本地模型推理慢（CPU 上 7B 生成完整计划常需 1-2 分钟），单独放宽 */
const LOCAL_UPSTREAM_TIMEOUT_MS = 120_000;

const chatLimiter = createRateLimiter({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: RATE_LIMIT_MAX_REQUESTS,
});

type LogFn = RequestLogger['log'];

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
  currentTime: string,
  preferences: { tone: number; detailed: boolean } | undefined,
  planDate: string,
  contextBlock = '',
): string {
  const tone = preferences?.tone ?? 35;
  const detailed = preferences?.detailed ?? false;
  const planLimit = detailed ? 8 : 4;
  const timeRule =
    planDate === today
      ? `当前本地时间是 ${currentTime}。今日任务必须安排在 ${currentTime} 之后，不能使用已经过去的时间；若用户指定的时间已过，调整到下一个合理时间，并在 reply 中说明。`
      : `本次安排的是未来日期 ${planDate}，不要受今天当前时刻限制。`;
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
  "habits": null 或 [
    {
      "name": "习惯名（不超过 30 字，如：打篮球）",
      "icon": "Droplets | BookOpen | Dumbbell | Moon | Pill | PenLine | Apple | Bike",
      "color": "blue | purple | green | rose | slate"
    }
  ],
  "ops": null 或 [
    { "type": "complete_task", "target": "任务短ID（如 3）" },
    { "type": "uncomplete_task", "target": "3" },
    { "type": "update_task", "target": "3", "time": "15:30", "title": "可选新标题", "date": "可选 YYYY-MM-DD" },
    { "type": "delete_task", "target": "3" },
    { "type": "toggle_habit_check", "habit": "习惯名", "date": "可选 YYYY-MM-DD", "checked": true },
    { "type": "create_recurring_task", "title": "跑步", "time": "19:00", "repeatRule": "daily | weekdays | weekly", "startDate": "可选" },
    { "type": "update_preferences", "tone": 0-100, "detailed": true, "city": "深圳" }
  ],
  "meta": null 或 { "mood": "happy | sad | anxious | tired | focused | peaceful", "energy": 0-100 的整数 }
}

规则：
1. 只根据最后一条用户消息决定本轮输出：历史轮次里已经执行过的操作不要重复执行，新请求与历史无关时不要沿用旧意图。
2. 今天的日期是 ${today}；本次计划的目标日期是 ${planDate}，plan 中的任务都安排在 ${planDate}，最多 ${planLimit} 个，按时间从早到晚排序。
3. 只有用户明确要求制定/调整计划，或明显需要被安排一天时才输出 plan；否则 plan 为 null。
4. 当用户想养成或创建一个习惯（如「每天打一小时篮球」「多喝水」「坚持阅读」）时，必须输出 habits 数组来创建习惯，不要把这类请求转成 plan 任务；习惯没有具体时间，由用户每天打卡，即使今天对应时间已过也照样创建。习惯类请求通常 plan 为 null。
5. 只有当用户明确要求对已有安排动手时才输出 ops：说完成了某事 → complete_task；说取消/不做了 → delete_task；说改时间/推迟/提前 → update_task（日期变了要同时给 date）；说打卡 → toggle_habit_check；带具体时间或具体星期的重复安排（如「每周一三五晚上七点跑步」）→ create_recurring_task，此时不要再创建同名习惯；用户要求调整说话风格或城市时必须输出 update_preferences 并落库，不能只在 reply 里口头答应（更温柔 tone=20，更简洁直接 tone=80，更详细 detailed=true，更简短 detailed=false，换城市 city=城市名）。target 必须是【当前数据】里出现过的任务短 ID，不能自己编。
6. 破坏性操作（delete_task、把已完成改回未完成）只在用户明确表达时执行，拿不准就不要输出 ops，并在 reply 里问一句确认。
7. 每次都必须输出 meta，用来记录用户此刻的情绪与能量。
8. ${toneRule}
9. ${detailRule}
10. ${timeRule}
11. 参考历史对话理解用户的长期偏好与约束，但不要重复问已经回答过的信息。
12. 不要输出 JSON 之外的任何字符。${contextBlock
    ? `

${contextBlock}

补充规则：用户询问已有安排（如「今天/明天有什么安排」「我还有什么没做完」）时，必须逐条列出对应日期的全部任务（包括时间已经过去的），逐条标注「已完成」「未完成」或「已过」，不要遗漏、不要编造，plan 与 habits 输出 null。`
    : ''}`;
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
1. plan、habits 与 ops 必须为 null，复盘不生成或修改任何内容。
2. 依据数据说话：完成得好就真诚夸奖，完成得少也不指责，关注感受与节奏。
3. 每次都必须输出 meta，记录用户此刻的情绪与能量。
4. ${toneRule}
5. 不要输出 JSON 之外的任何字符。`;
}

/** 每周洞察模式：基于近 7 天数据出周报，不产出计划/习惯/操作 */
function buildWeeklyReviewSystemPrompt(
  today: string,
  dataSummary: string,
  preferences: { tone: number; detailed: boolean } | undefined,
): string {
  const tone = preferences?.tone ?? 35;
  const toneRule =
    tone < 50
      ? '语气温柔、有陪伴感，先肯定这一周的坚持，再轻轻给建议。'
      : '语气理性、克制，直接给趋势判断和下周最值得做的一件事。';

  return `你是 DayMind，一个温柔、简洁的治愈系日程助手。

用户想看最近一周（截至 ${today}）的洞察。以下是真实统计数据：
${dataSummary}

你必须只输出一个合法的 JSON 对象（不要 Markdown 代码块、不要在 JSON 之外输出任何字符），结构如下：
{
  "reply": "周报正文：先说一句总体状态，再分别用一两句讲任务完成、专注投入、心情能量、习惯坚持（没有数据的项跳过），最后给下周一条具体可执行的建议，不超过 220 字",
  "plan": null,
  "habits": null,
  "ops": null,
  "meta": { "mood": "happy | sad | anxious | tired | focused | peaceful", "energy": 0-100 的整数 }
}

规则：
1. plan、habits、ops 必须为 null，周报不生成或修改任何内容。
2. 用数据说话：引用统计里的具体数字，趋势用「上升/下降/持平」描述；任务、专注、心情、习惯四项里只要有数据就必须提到（含习惯打卡率），数据不足的项目才跳过，不要编造。
3. 只评价这一周，不要重复今天的任务清单。
4. 每次都必须输出 meta，记录用户此刻的情绪与能量（没有新信息时用 peaceful / 75）。
5. ${toneRule}
6. 不要输出 JSON 之外的任何字符。`;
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
async function safePersist(
  log: LogFn,
  event: string,
  task: () => Promise<unknown>,
): Promise<void> {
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

async function persistUserMessage(userId: string, content: string): Promise<void> {
  // 只对「短时间内的同一条消息」去重：网络失败后点重试不该把这句话记两遍，
  // 但隔一段时间又说同样一句（例如「好的」）时应该照常记录。
  const since = new Date(Date.now() - 60_000);
  const latest = await prisma.chatMessage.findFirst({
    where: { userId, role: 'user', createdAt: { gte: since } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  if (latest?.content === content) return;
  await prisma.chatMessage.create({ data: { userId, role: 'user', content } });
}

/** 从数据库读取当前用户最近对话作为模型记忆，避免客户端每次重复携带全部历史 */
async function loadMemoryMessages(
  userId: string,
): Promise<{ role: 'user' | 'assistant'; content: string }[]> {
  const rows = await prisma.chatMessage.findMany({
    where: { userId },
    // 同一毫秒写入的消息靠 id 兜底排序，避免记忆顺序在边界上抖动
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: MESSAGE_MEMORY_LIMIT,
  });
  return rows.reverse().map((row) => ({
    role: row.role === 'ai' ? 'assistant' : 'user',
    content: row.content,
  }));
}

async function persistAssistantMessage(
  userId: string,
  content: string,
  showTasks: boolean,
): Promise<void> {
  await prisma.chatMessage.create({ data: { userId, role: 'ai', content, showTasks } });
}

async function persistMeta(userId: string, meta: { mood: string; energy: number }): Promise<void> {
  await prisma.preference.upsert({
    where: { userId },
    update: { mood: meta.mood, energy: meta.energy },
    create: { userId, mood: meta.mood, energy: meta.energy },
  });
  // 追加历史记录，供数据洞察生成心情/能量趋势
  await prisma.moodLog.create({ data: { userId, mood: meta.mood, energy: meta.energy } });
}

/** 复盘模式：汇总某天的任务与专注数据（查询失败由调用方兜底） */
async function loadTodayDataSummary(userId: string, today: string): Promise<string> {
  const dayStart = new Date(`${today}T00:00:00`);
  const [dayTasks, sessions] = await Promise.all([
    prisma.task.findMany({
      where: { userId, date: today },
      orderBy: { time: 'asc' },
    }),
    prisma.focusSession.findMany({
      where: {
        userId,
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

/** 每周洞察：汇总近 7 天任务完成率、专注时长、心情曲线与习惯打卡率 */
async function loadWeeklyDataSummary(userId: string, today: string): Promise<string> {
  const days = recentDateKeys(7); // 含今天，从旧到新
  const start = days[0];
  const dayStart = new Date(`${start}T00:00:00`);
  const endExclusive = new Date(`${today}T00:00:00`);
  endExclusive.setDate(endExclusive.getDate() + 1);

  const [tasks, sessions, moods, habits] = await Promise.all([
    prisma.task.findMany({
      where: { userId, date: { in: days } },
      select: { date: true, completed: true },
    }),
    prisma.focusSession.findMany({
      where: { userId, startedAt: { gte: dayStart, lt: endExclusive } },
      select: { startedAt: true, durationMs: true },
    }),
    prisma.moodLog.findMany({
      where: { userId, createdAt: { gte: dayStart, lt: endExclusive } },
      orderBy: { createdAt: 'asc' },
      select: { mood: true, energy: true },
    }),
    prisma.habit.findMany({
      where: { userId },
      select: { name: true, checks: { where: { date: { in: days } }, select: { date: true } } },
    }),
  ]);

  const lines = [`统计区间：${start} 至 ${today}（7 天）`];

  if (tasks.length === 0) {
    lines.push('任务：这周没有安排任务。');
  } else {
    const done = tasks.filter((task) => task.completed).length;
    const rate = Math.round((done / tasks.length) * 100);
    const perDay = days
      .map((date) => {
        const dayTasks = tasks.filter((task) => task.date === date);
        if (dayTasks.length === 0) return null;
        return `${date.slice(5)} ${dayTasks.filter((task) => task.completed).length}/${dayTasks.length}`;
      })
      .filter(Boolean)
      .join('、');
    lines.push(`任务：共 ${tasks.length} 项，完成 ${done} 项（${rate}%）。每日：${perDay}`);
  }

  const totalMinutes = Math.round(sessions.reduce((sum, s) => sum + s.durationMs, 0) / 60_000);
  if (sessions.length === 0) {
    lines.push('专注：这周没有专注记录。');
  } else {
    const byDay = new Map<string, number>();
    for (const session of sessions) {
      const key = toDateKey(session.startedAt);
      byDay.set(key, (byDay.get(key) ?? 0) + session.durationMs);
    }
    const peak = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];
    lines.push(
      `专注：共 ${totalMinutes} 分钟、${sessions.length} 次，日均 ${Math.round(totalMinutes / 7)} 分钟；最长 ${peak[0].slice(5)} ${Math.round(peak[1] / 60_000)} 分钟。`,
    );
  }

  if (moods.length === 0) {
    lines.push('心情：这周没有记录。');
  } else {
    const avgEnergy = Math.round(moods.reduce((sum, m) => sum + m.energy, 0) / moods.length);
    const counts = new Map<string, number>();
    moods.forEach((m) => counts.set(m.mood, (counts.get(m.mood) ?? 0) + 1));
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    lines.push(
      `心情：记录 ${moods.length} 次，平均能量 ${avgEnergy}；最常见心情 ${top[0]}（${top[1]} 次）。`,
    );
  }

  if (habits.length === 0) {
    lines.push('习惯：还没有设置习惯。');
  } else {
    lines.push(
      `习惯打卡：${habits.map((habit) => `${habit.name} ${habit.checks.length}/7 天`).join('、')}。`,
    );
  }

  return lines.join('\n');
}

interface ContextTaskRef {
  id: string;
  date: string;
  time: string;
  title: string;
  completed: boolean;
}

interface UserContext {
  /** 注入 system prompt 的紧凑数据块 */
  block: string;
  /** 短 ID -> 任务引用，ops 执行时用于归属校验 */
  taskRefs: Map<string, ContextTaskRef>;
}

function shiftDateKey(dateKey: string, offsetDays: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + offsetDays);
  return toDateKey(date);
}

function contextDateLabel(dateKey: string, today: string): string {
  if (dateKey === today) return '今天';
  if (dateKey === shiftDateKey(today, 1)) return '明天';
  if (dateKey === shiftDateKey(today, 2)) return '后天';
  const [, month, day] = dateKey.split('-').map(Number);
  return `${month}月${day}日 ${weekdayLabel(dateKey)}`;
}

/**
 * 读取近三天（含 planDate）的任务与习惯打卡状态，注入模型上下文。
 * 短 ID 是本次请求内的一次性编号，ops 只能引用它们，服务端再映射回真实任务并校验归属。
 */
async function loadUserContext(
  userId: string,
  today: string,
  planDate: string,
): Promise<UserContext> {
  const dates = Array.from(
    new Set([today, shiftDateKey(today, 1), shiftDateKey(today, 2), planDate]),
  ).sort();

  const [tasks, habits] = await Promise.all([
    prisma.task.findMany({
      where: { userId, date: { in: dates } },
      orderBy: [{ date: 'asc' }, { time: 'asc' }],
      select: { id: true, date: true, time: true, title: true, completed: true },
    }),
    prisma.habit.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { name: true, checks: { where: { date: today }, select: { id: true } } },
    }),
  ]);

  const taskRefs = new Map<string, ContextTaskRef>();
  const taskLines: string[] = [];
  let currentDate = '';

  tasks.forEach((task) => {
    const shortId = String(taskRefs.size + 1);
    taskRefs.set(shortId, {
      id: task.id,
      date: task.date,
      time: task.time,
      title: task.title,
      completed: task.completed,
    });
    if (task.date !== currentDate) {
      currentDate = task.date;
      taskLines.push(`— ${contextDateLabel(task.date, today)}（${task.date}）`);
    }
    taskLines.push(`#${shortId} ${task.time} ${task.title}${task.completed ? '（已完成）' : ''}`);
  });

  const habitLine =
    habits.length === 0
      ? '还没有设置任何习惯。'
      : habits
          .map((habit) => `${habit.name}${habit.checks.length > 0 ? ' ✓已打卡' : ' ○未打卡'}`)
          .join('、');

  const block = `【当前数据】以下是你已经掌握的真实数据，回答日程类问题时直接引用，不要编造：
任务（短 ID 供后续操作引用）：
${taskLines.length > 0 ? taskLines.join('\n') : '近三天还没有任何任务安排。'}
习惯（今天 ${today} 的打卡状态）：${habitLine}`;

  return { block, taskRefs };
}

/** 创建 AI 输出的习惯：同名（忽略大小写）习惯已存在时跳过，不重复创建 */
async function persistHabits(
  userId: string,
  habits: AiHabit[],
): Promise<{ created: { id: string; name: string; icon: string; color: string }[]; skippedNames: string[] }> {
  const existing = await prisma.habit.findMany({ where: { userId }, select: { name: true } });
  const existingNames = new Set(existing.map((row) => row.name.trim().toLowerCase()));

  const created: { id: string; name: string; icon: string; color: string }[] = [];
  const skippedNames: string[] = [];
  // 同一轮里模型重复输出同名习惯也只创建一次
  const seen = new Set<string>();

  for (const habit of habits) {
    const key = habit.name.trim().toLowerCase();
    if (existingNames.has(key) || seen.has(key)) {
      skippedNames.push(habit.name);
      continue;
    }
    const row = await prisma.habit.create({
      data: { userId, name: habit.name, icon: habit.icon, color: habit.color },
    });
    seen.add(key);
    created.push({ id: row.id, name: row.name, icon: row.icon, color: row.color });
  }

  return { created, skippedNames };
}

interface OpsResult {
  ok: number;
  failed: number;
  /** 每条指令的执行说明，拼进回复让用户看到「到底动了什么」 */
  notes: string[];
}

/**
 * 本地 7B 倾向把「以后简洁点」当成闲聊口头答应，不稳妥地输出 ops。
 * 对这类明确的偏好指令做确定性兜底：模型没给 ops 时也能落库。
 */
function inferPreferenceOps(text: string): AiOp[] {
  const ops: AiOp[] = [];
  if (!/(以后|今后|说话|语气|风格|回复)/.test(text)) return ops;
  if (/(简洁|直接|精简|简短|干脆)/.test(text)) {
    ops.push({ type: 'update_preferences', tone: 80 });
  } else if (/(温柔|耐心|暖一点|共情)/.test(text)) {
    ops.push({ type: 'update_preferences', tone: 20 });
  }
  if (/(详细|多写|细致|具体一点)/.test(text)) {
    ops.push({ type: 'update_preferences', detailed: true });
  } else if (/(简短|少写|别太长|精简)/.test(text)) {
    ops.push({ type: 'update_preferences', detailed: false });
  }
  return ops;
}

/**
 * 按白名单执行 AI 操作指令。
 * - 只能引用注入上下文里的短 ID，且强制 userId 归属校验，越权引用一律按「找不到」处理；
 * - 每条指令独立 try/catch，单条失败不影响其余指令，也绝不阻断聊天主流程。
 */
async function applyOps(
  userId: string,
  ops: AiOp[],
  taskRefs: Map<string, ContextTaskRef>,
  today: string,
  currentTime: string,
): Promise<OpsResult> {
  const result: OpsResult = { ok: 0, failed: 0, notes: [] };
  const failNote = (note: string) => {
    result.failed += 1;
    result.notes.push(`${note}（未执行）`);
  };

  for (const op of ops) {
    try {
      switch (op.type) {
        case 'complete_task':
        case 'uncomplete_task': {
          const ref = taskRefs.get(op.target);
          if (!ref) {
            failNote(`找不到编号 #${op.target}`);
            break;
          }
          const updated = await prisma.task.updateMany({
            where: { id: ref.id, userId },
            data: { completed: op.type === 'complete_task' },
          });
          if (updated.count === 0) {
            failNote(`找不到任务「${ref.title}」`);
            break;
          }
          result.ok += 1;
          result.notes.push(
            `${op.type === 'complete_task' ? '完成' : '重新打开'}任务「${ref.title}」`,
          );
          break;
        }

        case 'update_task': {
          const ref = taskRefs.get(op.target);
          if (!ref) {
            failNote(`找不到编号 #${op.target}`);
            break;
          }
          const data: { time?: string; title?: string; date?: string } = {};
          if (op.time !== undefined) data.time = op.time;
          if (op.title !== undefined) data.title = op.title;
          if (op.date !== undefined) data.date = op.date;
          if (Object.keys(data).length === 0) {
            failNote(`#${op.target} 没有给出要修改的内容`);
            break;
          }
          const updated = await prisma.task.updateMany({ where: { id: ref.id, userId }, data });
          if (updated.count === 0) {
            failNote(`找不到任务「${ref.title}」`);
            break;
          }
          result.ok += 1;
          result.notes.push(`调整任务「${ref.title}」`);
          break;
        }

        case 'delete_task': {
          const ref = taskRefs.get(op.target);
          if (!ref) {
            failNote(`找不到编号 #${op.target}`);
            break;
          }
          const deleted = await prisma.task.deleteMany({ where: { id: ref.id, userId } });
          if (deleted.count === 0) {
            failNote(`找不到任务「${ref.title}」`);
            break;
          }
          result.ok += 1;
          result.notes.push(`删除任务「${ref.title}」`);
          break;
        }

        case 'toggle_habit_check': {
          const habits = await prisma.habit.findMany({
            where: { userId },
            select: { id: true, name: true },
          });
          const habit = habits.find(
            (row) => row.name.trim().toLowerCase() === op.habit.trim().toLowerCase(),
          );
          if (!habit) {
            failNote(`找不到习惯「${op.habit}」`);
            break;
          }
          const date = op.date ?? today;
          const existing = await prisma.habitCheck.findUnique({
            where: { habitId_date: { habitId: habit.id, date } },
          });
          const target = op.checked ?? !existing;
          if (target && !existing) {
            await prisma.habitCheck.create({ data: { habitId: habit.id, date } });
          } else if (!target && existing) {
            await prisma.habitCheck.delete({
              where: { habitId_date: { habitId: habit.id, date } },
            });
          }
          result.ok += 1;
          result.notes.push(`${target ? '打卡' : '取消打卡'}「${habit.name}」`);
          break;
        }

        case 'create_recurring_task': {
          // 今天对应时间已过时从明天开始，避免创建一条刚生成就过期的重复任务
          const startBase = op.startDate ?? today;
          const shifted = startBase === today && op.time < currentTime;
          const start = shifted ? shiftDateKey(today, 1) : startBase;
          const dates = expandOccurrenceDates(start, op.repeatRule);
          await prisma.task.createMany({
            data: dates.map((date) => ({
              userId,
              date,
              time: op.time,
              title: op.title,
              desc: op.desc,
              color: 'blue',
              icon: 'Sparkles',
              priority: 'medium',
              estimatedMinutes: op.estimatedMinutes ?? null,
              repeatRule: op.repeatRule,
              source: 'ai',
            })),
          });
          result.ok += 1;
          result.notes.push(
            `创建重复任务「${op.title}」（${REPEAT_LABEL[op.repeatRule]}，共 ${dates.length} 天）`,
          );
          break;
        }

        case 'update_preferences': {
          const data: { tone?: number; detailed?: boolean; city?: string } = {};
          if (op.tone !== undefined) data.tone = op.tone;
          if (op.detailed !== undefined) data.detailed = op.detailed;
          if (op.city !== undefined) data.city = op.city;
          if (Object.keys(data).length === 0) {
            failNote('没有给出要修改的偏好');
            break;
          }
          await prisma.preference.upsert({
            where: { userId },
            update: data,
            create: { userId, ...data },
          });
          result.ok += 1;
          result.notes.push('更新了偏好设置');
          break;
        }
      }
    } catch (error) {
      failNote(`${op.type} 执行失败`);
      console.error('[chat] op_failed', op.type, error);
    }
  }

  return result;
}

/** 用新计划替换目标日期的任务，并保留数据库中生成的 id */
async function persistPlan(userId: string, plan: TaskData[], planDate: string): Promise<TaskData[]> {
  const operations = [
    // 只替换当前用户当天的普通任务，重复任务的单次条目保留，避免重新规划时被清空
    prisma.task.deleteMany({ where: { userId, date: planDate, repeatRule: 'none' } }),
    ...plan.map((task) =>
      prisma.task.create({
        data: {
          id: task.id,
          userId,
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
  context: {
    userId: string;
    startedAt: number;
    attempt: number;
    today: string;
    currentTime: string;
    /** 本次请求注入上下文的短 ID 映射，ops 只能引用其中的任务 */
    taskRefs: Map<string, ContextTaskRef>;
    /** 用户本轮原话，用于偏好类指令的确定性兜底 */
    lastUserText: string;
    log: LogFn;
  },
  allowPlan = true,
): Promise<ChatReply> {
  const json = extractJsonObject(content);
  if (json === null) {
    context.log('warn', 'invalid_ai_output', { reason: 'not_json', attempt: context.attempt });
    await safePersist(context.log, 'persist_reply_failed', () =>
      persistAssistantMessage(context.userId, FALLBACK_INVALID_REPLY, false),
    );
    return { reply: FALLBACK_INVALID_REPLY, plan: null, habitsCreated: [], opsApplied: { ok: 0, failed: 0 }, meta: null, planApplied: false };
  }

  const validated = aiOutputSchema.safeParse(json);
  if (!validated.success) {
    context.log('warn', 'invalid_ai_output', {
      reason: 'schema_mismatch',
      issues: validated.error.issues
        .slice(0, 3)
        .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`),
      attempt: context.attempt,
    });
    await safePersist(context.log, 'persist_reply_failed', () =>
      persistAssistantMessage(context.userId, FALLBACK_INVALID_REPLY, false),
    );
    return { reply: FALLBACK_INVALID_REPLY, plan: null, habitsCreated: [], opsApplied: { ok: 0, failed: 0 }, meta: null, planApplied: false };
  }

  const output = validated.data;

  // 今日计划里早于当前时刻的任务直接剔除：整轮拒绝会让用户一无所获，
  // 只保留还能执行的部分，并在回复里说明被略过了几条。
  const requested = allowPlan && output.plan ? output.plan : [];
  const kept =
    planDate === context.today
      ? requested.filter((task) => task.time >= context.currentTime)
      : requested;
  const droppedCount = requested.length - kept.length;
  if (droppedCount > 0) {
    context.log('warn', 'past_plan_dropped', {
      currentTime: context.currentTime,
      planDate,
      dropped: droppedCount,
      kept: kept.length,
    });
  }

  // 复盘模式不产出计划：即使模型越权输出了 plan 也直接忽略
  const plan: TaskData[] | null =
    kept.length > 0
      ? kept.map((task) => ({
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
  const baseReply =
    output.reply.trim() || '我收到了你的消息，但这次没能组织好语言，请再试一次 🌸';
  const dropNote =
    droppedCount === 0
      ? ''
      : plan === null
        ? `\n\n（今天 ${context.currentTime} 之前的时间都已过去，这次没有可执行的新任务安排，原计划保持不变）`
        : `\n\n（已略过 ${droppedCount} 个早于 ${context.currentTime} 的安排）`;

  // 习惯创建与当日时间无关：即使对应时段已过，习惯也会落库供明天开始打卡。
  // 复盘模式（allowPlan=false）不创建任何东西。
  // 两道确定性去重：与同一轮 ops 里的重复任务/打卡同名的习惯不再重复创建。
  const recurringTitles = (allowPlan && output.ops ? output.ops : [])
    .filter((op) => op.type === 'create_recurring_task')
    .map((op) => op.title);
  const checkedHabits = (allowPlan && output.ops ? output.ops : [])
    .filter((op) => op.type === 'toggle_habit_check')
    .map((op) => op.habit);
  const requestedHabits = (allowPlan && output.habits ? output.habits : []).filter((habit) => {
    const name = habit.name.trim().toLowerCase();
    const overlapsTask = recurringTitles.some((title) => {
      const lower = title.toLowerCase();
      return lower.includes(name) || name.includes(lower);
    });
    const overlapsCheck = checkedHabits.some((value) => value.trim().toLowerCase() === name);
    return !overlapsTask && !overlapsCheck;
  });
  let habitsCreated: ChatReply['habitsCreated'] = [];
  let habitNote = '';
  if (requestedHabits.length > 0) {
    try {
      const { created, skippedNames } = await persistHabits(context.userId, requestedHabits);
      habitsCreated = created;
      if (created.length > 0) {
        habitNote += `\n\n（已为你创建习惯：${created.map((h) => `「${h.name}」`).join('')}，可在「习惯」页每天打卡）`;
      }
      if (skippedNames.length > 0) {
        habitNote += `\n\n（习惯 ${skippedNames.map((name) => `「${name}」`).join('')} 已存在，未重复创建）`;
      }
      if (created.length > 0) {
        context.log('info', 'habits_created', {
          userId: context.userId,
          count: created.length,
          skipped: skippedNames.length,
        });
      }
    } catch (error) {
      context.log('error', 'persist_habits_failed', {
        reason: error instanceof Error ? error.message : 'unknown',
      });
    }
  }

  // 先落计划（会替换当天普通任务），再执行 ops，避免操作结果被随后的计划替换覆盖
  if (plan) {
    await safePersist(context.log, 'persist_plan_failed', () =>
      persistPlan(context.userId, plan, planDate),
    );
  }

  // 操作指令：复盘模式不执行；单条失败只记说明，不阻断聊天
  let requestedOps = allowPlan && output.ops ? output.ops : [];
  if (allowPlan && requestedOps.length === 0) {
    const inferred = inferPreferenceOps(context.lastUserText);
    if (inferred.length > 0) {
      requestedOps = inferred;
      context.log('info', 'ops_inferred', { count: inferred.length });
    }
  }
  let opsResult: OpsResult = { ok: 0, failed: 0, notes: [] };
  if (requestedOps.length > 0) {
    opsResult = await applyOps(
      context.userId,
      requestedOps,
      context.taskRefs,
      context.today,
      context.currentTime,
    );
    context.log('info', 'ops_applied', {
      total: requestedOps.length,
      ok: opsResult.ok,
      failed: opsResult.failed,
    });
  }
  const opsNote = opsResult.notes.length > 0 ? `\n\n（${opsResult.notes.join('；')}）` : '';

  const reply = `${baseReply}${dropNote}${habitNote}${opsNote}`;
  await safePersist(context.log, 'persist_reply_failed', () =>
    persistAssistantMessage(
      context.userId,
      reply,
      Boolean(plan) || habitsCreated.length > 0 || opsResult.ok > 0,
    ),
  );
  if (output.meta) {
    await safePersist(context.log, 'persist_meta_failed', () =>
      persistMeta(context.userId, output.meta!),
    );
  }

  context.log('info', 'success', {
    userId: context.userId,
    latencyMs: Date.now() - context.startedAt,
    attempt: context.attempt,
    planDate,
    planSize: plan?.length ?? 0,
    habitsCreated: habitsCreated.length,
    opsOk: opsResult.ok,
    opsFailed: opsResult.failed,
    hasMeta: Boolean(output.meta),
  });

  return {
    reply,
    plan,
    habitsCreated,
    opsApplied: { ok: opsResult.ok, failed: opsResult.failed },
    meta: output.meta ?? null,
    planApplied: Boolean(plan),
  };
}

/** 流式路径：SSE 下发 delta 快照逐字上屏，完整 JSON 到齐后统一校验落库并发 final 事件 */
function streamChatResponse(
  env: AiEnv,
  messages: { role: string; content: string }[],
  planDate: string,
  context: {
    userId: string;
    startedAt: number;
    today: string;
    currentTime: string;
    taskRefs: Map<string, ContextTaskRef>;
    lastUserText: string;
  },
  log: LogFn,
  onFinish: (status: number, data?: Record<string, unknown>) => void,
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
      let finalSent = false;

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
          userId: context.userId,
          startedAt: context.startedAt,
          attempt: usedAttempt,
          today: context.today,
          currentTime: context.currentTime,
          taskRefs: context.taskRefs,
          lastUserText: context.lastUserText,
          log,
        }, allowPlan);
        finalSent = true;
        send({ type: 'final', data: result });
      } catch (error) {
        log('error', 'stream_failed', {
          reason: error instanceof Error ? error.message : 'unknown',
        });
        send({ type: 'error', message: 'AI 服务暂时不可用，请稍后重试' });
      } finally {
        onFinish(200, {
          streamed: deltaSent,
          finalSent,
          aborted: clientSignal?.aborted ?? false,
        });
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

async function handleChat(request: Request, logger: RequestLogger): Promise<Response> {
  const startedAt = Date.now();
  const log = logger.log;

  // 先挡跨站写请求，再计入配额，避免第三方页面白刷限流
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const ip = getClientIp(request);

  const rate = chatLimiter.check(`chat:${auth.user.id}:${ip}`);
  if (!rate.allowed) {
    log('warn', 'rate_limited', { userId: auth.user.id, ip, retryAfter: rate.retryAfter });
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

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = chatRequestSchema.safeParse(body.value);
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
  const currentTime = parsed.data.localTime ?? toTimeKey(new Date());
  const planDate = parsed.data.targetDate ?? today;
  const preferences = parsed.data.preferences ?? { tone: 35, detailed: false };
  const mode = parsed.data.mode ?? 'plan';

  // 先把当前用户消息落库，再用最近对话作为模型记忆
  const lastUser = [...parsed.data.messages].reverse().find((message) => message.role === 'user');
  const lastUserText = lastUser?.content ?? '';
  let modelHistory = parsed.data.messages;
  if (lastUser) {
    await safePersist(log, 'persist_user_failed', () =>
      persistUserMessage(auth.user.id, lastUser.content),
    );
    const memory = await loadMemoryMessages(auth.user.id).catch(() => []);
    if (memory.length > 0) modelHistory = memory;
  }

  let systemPrompt: string;
  // 短 ID 映射只在 plan 模式下注入；复盘类请求不执行任何操作
  let taskRefs = new Map<string, ContextTaskRef>();
  if (mode === 'weekly-review') {
    const dataSummary = await loadWeeklyDataSummary(auth.user.id, today).catch(
      () => '近 7 天暂无可统计的数据。',
    );
    systemPrompt = buildWeeklyReviewSystemPrompt(today, dataSummary, preferences);
  } else if (mode === 'review') {
    const dataSummary = await loadTodayDataSummary(auth.user.id, today).catch(
      () => '今天暂无可统计的数据。',
    );
    systemPrompt = buildReviewSystemPrompt(today, dataSummary, preferences);
  } else {
    // 上下文注入：让模型看得见已有的任务与习惯，才能回答「今天还有什么」并精确引用任务
    const context = await loadUserContext(auth.user.id, today, planDate).catch((error) => {
      log('warn', 'context_load_failed', {
        reason: error instanceof Error ? error.message : 'unknown',
      });
      return { block: '', taskRefs: new Map<string, ContextTaskRef>() };
    });
    taskRefs = context.taskRefs;
    systemPrompt = buildSystemPrompt(today, currentTime, preferences, planDate, context.block);
    // 天气是增强信息：拉取失败或过慢时直接省略该段，绝不影响规划主流程
    const preference = await prisma.preference
      .findUnique({ where: { userId: auth.user.id } })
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
      { userId: auth.user.id, startedAt, today, currentTime, taskRefs, lastUserText },
      log,
      (status, data) => logger.finish(status, data),
      mode === 'plan',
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
    {
      userId: auth.user.id,
      startedAt,
      attempt: usedAttempt,
      today,
      currentTime,
      taskRefs,
      lastUserText,
      log,
    },
    mode === 'plan',
  );
  return ok(result);
}

export async function POST(request: Request): Promise<Response> {
  const logger = createRequestLogger('api/chat', request);

  try {
    const response = await handleChat(request, logger);
    // SSE 的 finish 在流结束时由 streamChatResponse 回调，避免提前记成完成
    const streaming = response.headers.get('content-type')?.includes('text/event-stream');
    if (!streaming) logger.finish(response.status);
    return withRequestId(response, logger.requestId);
  } catch (error) {
    logger.finish(500);
    return withRequestId(toErrorResponse(error, 'api/chat'), logger.requestId);
  }
}
