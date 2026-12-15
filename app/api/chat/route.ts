import { requireUser } from '@/lib/auth';
import { chatRequestSchema } from '@/lib/schemas';
import { AiEnv, EnvError, getAiEnv } from '@/lib/env';
import { todayKey, toTimeKey } from '@/lib/date';
import { loadUserContext, type ContextTaskRef } from '@/lib/chat/context';
import { callModel, UpstreamError } from '@/lib/chat/model';
import { loadTodayDataSummary, loadMemoryMessages, persistUserMessage, safePersist, withTimeout } from '@/lib/chat/persist';
import {
  buildSystemPrompt,
  buildReviewSystemPrompt,
  buildWeeklyReviewSystemPrompt,
} from '@/lib/chat/prompts';
import { buildChatResult } from '@/lib/chat/result';
import { streamChatResponse } from '@/lib/chat/stream';
import { loadWeeklyDataSummary } from '@/lib/chat/weekly';
import { prisma } from '@/lib/db';
import { formatWeatherForPrompt, getWeatherSummary } from '@/lib/weather';
import { toErrorResponse } from '@/lib/errors';
import { fail, getClientIp, guardWrite, ok, readJsonBody, withRequestId } from '@/lib/http';
import { createRequestLogger, type RequestLogger } from '@/lib/observability';
import { createRateLimiter } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;

const chatLimiter = createRateLimiter({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: RATE_LIMIT_MAX_REQUESTS,
});

/** 按请求模式组装 system prompt；返回本次注入的短 ID 映射 */
async function buildPromptForRequest(
  userId: string,
  mode: string,
  today: string,
  currentTime: string,
  planDate: string,
  preferences: { tone: number; detailed: boolean } | undefined,
  log: RequestLogger['log'],
): Promise<{ systemPrompt: string; taskRefs: Map<string, ContextTaskRef> }> {
  if (mode === 'weekly-review') {
    const dataSummary = await loadWeeklyDataSummary(userId, today).catch(
      () => '近 7 天暂无可统计的数据。',
    );
    return {
      systemPrompt: buildWeeklyReviewSystemPrompt(today, dataSummary, preferences),
      taskRefs: new Map(),
    };
  }

  if (mode === 'review') {
    const dataSummary = await loadTodayDataSummary(userId, today).catch(
      () => '今天暂无可统计的数据。',
    );
    return {
      systemPrompt: buildReviewSystemPrompt(today, dataSummary, preferences),
      taskRefs: new Map(),
    };
  }

  // 上下文注入：让模型看得见已有的任务与习惯，才能回答「今天还有什么」并精确引用任务
  const context = await loadUserContext(userId, today, planDate).catch((error) => {
    log('warn', 'context_load_failed', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return { block: '', taskRefs: new Map<string, ContextTaskRef>() };
  });
  let systemPrompt = buildSystemPrompt(today, currentTime, preferences, planDate, context.block);

  // 天气是增强信息：拉取失败或过慢时直接省略该段，绝不影响规划主流程
  const preference = await prisma.preference
    .findUnique({ where: { userId } })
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

  return { systemPrompt, taskRefs: context.taskRefs };
}

/** 非流式调用：失败可重试一次，耗尽返回 502 */
async function completeModel(
  env: AiEnv,
  messages: { role: string; content: string }[],
  log: RequestLogger['log'],
  startedAt: number,
): Promise<{ content: string; usedAttempt: number } | Response> {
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
        error instanceof UpstreamError ? error : new UpstreamError('未知上游错误', 0, false);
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

  return { content, usedAttempt };
}

async function handleChat(request: Request, logger: RequestLogger): Promise<Response> {
  const startedAt = Date.now();
  const log = logger.log;

  // 先挡跨站写请求，再计入配额，避免第三方页面白刷限流
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser();
  if (!auth.user) return auth.response;
  const userId = auth.user.id;

  const ip = getClientIp(request);

  const rate = await chatLimiter.check(`chat:${userId}:${ip}`);
  if (!rate.allowed) {
    log('warn', 'rate_limited', { userId, ip, retryAfter: rate.retryAfter });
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
      persistUserMessage(userId, lastUser.content),
    );
    const memory = await loadMemoryMessages(userId).catch(() => []);
    if (memory.length > 0) modelHistory = memory;
  }

  const { systemPrompt, taskRefs } = await buildPromptForRequest(
    userId,
    mode,
    today,
    currentTime,
    planDate,
    preferences,
    log,
  );

  const messages = [{ role: 'system', content: systemPrompt }, ...modelHistory];

  // 流式请求走 SSE 路径（逐字上屏，完整 JSON 到齐后统一校验落库）
  if (parsed.data.stream === true) {
    return streamChatResponse(
      env,
      messages,
      planDate,
      { userId, startedAt, today, currentTime, taskRefs, lastUserText },
      log,
      (status, data) => logger.finish(status, data),
      mode === 'plan',
      request.signal,
    );
  }

  const completion = await completeModel(env, messages, log, startedAt);
  if (completion instanceof Response) return completion;

  const result = await buildChatResult(
    completion.content,
    planDate,
    {
      userId,
      startedAt,
      attempt: completion.usedAttempt,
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
