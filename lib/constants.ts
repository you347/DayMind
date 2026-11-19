/**
 * 送给模型的历史消息上限（不含 system prompt）。
 * 本地 7B 在长历史上容易把旧意图当成本轮指令，10 条（5 轮）足够保持连续性又不串话。
 */
export const MESSAGE_MEMORY_LIMIT = 10;
