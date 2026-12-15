import type { AiEnv } from '../env';
import type { ContextTaskRef } from './context';
import { callModelStream, UpstreamError } from './model';
import { buildChatResult } from './result';
import type { LogFn } from './persist';

export type StreamContext = {
  userId: string;
  startedAt: number;
  today: string;
  currentTime: string;
  taskRefs: Map<string, ContextTaskRef>;
  lastUserText: string;
};

/** 流式路径：SSE 下发 delta 快照逐字上屏，完整 JSON 到齐后统一校验落库并发 final 事件 */
export function streamChatResponse(
  env: AiEnv,
  messages: { role: string; content: string }[],
  planDate: string,
  context: StreamContext,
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
            raw = await callModelStream(
              env,
              messages,
              useJsonMode,
              (snapshot) => {
                if (!deltaSent) {
                  deltaSent = true;
                  log('info', 'stream_started', { attempt });
                }
                send({ type: 'delta', text: snapshot });
              },
              clientSignal,
            );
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

        const result = await buildChatResult(
          raw,
          planDate,
          {
            userId: context.userId,
            startedAt: context.startedAt,
            attempt: usedAttempt,
            today: context.today,
            currentTime: context.currentTime,
            taskRefs: context.taskRefs,
            lastUserText: context.lastUserText,
            log,
          },
          allowPlan,
        );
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
