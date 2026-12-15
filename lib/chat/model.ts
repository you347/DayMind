import { AiEnv, isLocalUrl } from '../env';

const UPSTREAM_TIMEOUT_MS = 30_000;
/** 本地模型推理慢（CPU 上 7B 生成完整计划常需 1-2 分钟），单独放宽 */
const LOCAL_UPSTREAM_TIMEOUT_MS = 120_000;

export class UpstreamError extends Error {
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

type ModelMessage = { role: string; content: string };

function upstreamTimeoutFor(env: AiEnv): number {
  return isLocalUrl(env.AI_API_URL) ? LOCAL_UPSTREAM_TIMEOUT_MS : UPSTREAM_TIMEOUT_MS;
}

function requestHeaders(env: AiEnv): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  // 本地 Ollama 不校验 Authorization，只在配置了 Key 时发送
  if (env.AI_API_KEY) headers.Authorization = `Bearer ${env.AI_API_KEY}`;
  return headers;
}

/** 非流式调用模型，返回完整文本内容 */
export async function callModel(
  env: AiEnv,
  messages: ModelMessage[],
  useJsonMode: boolean,
): Promise<string> {
  const payload: Record<string, unknown> = {
    model: env.AI_MODEL,
    messages,
    temperature: 0.7,
    stream: false,
  };
  if (useJsonMode) payload.response_format = { type: 'json_object' };

  let response: Response;
  try {
    response = await fetch(env.AI_API_URL, {
      method: 'POST',
      headers: requestHeaders(env),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(upstreamTimeoutFor(env)),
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
export async function callModelStream(
  env: AiEnv,
  messages: ModelMessage[],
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

  // 前端断开时同步中止上游，避免本地模型继续空跑
  const timeoutSignal = AbortSignal.timeout(upstreamTimeoutFor(env));
  const signal = externalSignal ? AbortSignal.any([externalSignal, timeoutSignal]) : timeoutSignal;

  let response: Response;
  try {
    response = await fetch(env.AI_API_URL, {
      method: 'POST',
      headers: requestHeaders(env),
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
