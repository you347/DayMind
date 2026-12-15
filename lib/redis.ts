import Redis from 'ioredis';

/** 限流器只需要的最小子集，便于在单测中注入假实现 */
export interface RedisLike {
  eval(script: string, numkeys: number, ...args: (string | number)[]): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
}

const CONNECT_TIMEOUT_MS = 2_000;
/** 连接失败后的冷却时间：期间直接走进程内回退，避免每个请求都等一次连接超时 */
const RETRY_COOLDOWN_MS = 30_000;

let shared: Redis | null = null;
let connecting: Promise<Redis | null> | null = null;
let lastFailureAt = 0;

export function isRedisConfigured(): boolean {
  return Boolean(process.env.REDIS_URL?.trim());
}

/**
 * 获取共享 Redis 连接（按 REDIS_URL 懒连接）。
 *
 * - 未配置 REDIS_URL 返回 null，调用方回退到进程内限流；
 * - 连接失败后 30 秒内不再重试，避免 Redis 故障时每个请求都被连接超时拖慢；
 * - 连接断开时清空单例，冷却结束后下次请求自动重连。
 */
export async function getSharedRedis(): Promise<RedisLike | null> {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return null;
  if (shared) return shared;
  if (Date.now() - lastFailureAt < RETRY_COOLDOWN_MS) return null;

  if (!connecting) {
    connecting = connectOnce(url).finally(() => {
      connecting = null;
    });
  }
  return connecting;
}

async function connectOnce(url: string): Promise<Redis | null> {
  const client = new Redis(url, {
    lazyConnect: true,
    connectTimeout: CONNECT_TIMEOUT_MS,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    // 不在客户端内无限重连：由上限冷却 + 下次请求统一重试
    retryStrategy: () => null,
  });

  // 连接失败会通过 error 事件抛出，调用方通过返回值感知失败即可，避免未处理事件导致进程退出
  client.on('error', () => {});
  client.on('end', () => {
    if (shared === client) shared = null;
  });

  try {
    await client.connect();
    shared = client;
    lastFailureAt = 0;
    return client;
  } catch {
    lastFailureAt = Date.now();
    client.disconnect();
    return null;
  }
}

/** 供测试或关闭流程使用 */
export function resetSharedRedisForTests(): void {
  shared?.disconnect();
  shared = null;
  connecting = null;
  lastFailureAt = 0;
}
