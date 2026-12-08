import type { AiProvider } from '@prisma/client';
import type { AiProviderData } from '@/app/types';
import { prisma } from '../db';
import { getAiEnv, isLocalUrl, normalizeAiUrl } from '../env';
import { AppError } from '../errors';
import { maskKey, openSecret, sealSecret } from './crypto';
import { assertProviderUrl } from './guard-url';

/** 每个账号最多 5 个模型配置，和 API Key 的额度保持一致 */
export const MAX_PROVIDERS = 5;

/** 测试连接只打 /models，10 秒拿不到响应就当不可用 */
const TEST_TIMEOUT_MS = 10_000;
/** 上游报错文本可能很长，落库前截断 */
const TEST_ERROR_MAX = 200;

/** 前端 / chat 路由只需要「连接方式」，不关心库里的字段与密文 */
export interface ResolvedProvider {
  apiUrl: string;
  apiKey: string;
  model: string;
  isLocal: boolean;
  providerName: string;
}

export interface ProviderTestResult {
  ok: boolean;
  latencyMs?: number;
  model?: string;
  error?: string;
}

export interface ProviderCreateInput {
  name: string;
  kind: 'local' | 'cloud';
  baseUrl: string;
  apiKey?: string;
  model: string;
  isDefault?: boolean;
}

export type ProviderPatch = Partial<ProviderCreateInput>;

function normalizeKind(value: string): 'local' | 'cloud' {
  return value === 'local' ? 'local' : 'cloud';
}

/** 库里的 kind 可能是脏数据，统一收敛到合法枚举 */
export function toProviderData(row: AiProvider): AiProviderData {
  let apiKeyHint = '';
  if (row.apiKeyEnc) {
    const plain = openSecret(row.apiKeyEnc);
    apiKeyHint = plain === null ? '••••' : maskKey(plain);
  }

  return {
    id: row.id,
    name: row.name,
    kind: normalizeKind(row.kind),
    baseUrl: row.baseUrl,
    model: row.model,
    isDefault: row.isDefault,
    apiKeyHint,
    lastTestedAt: row.lastTestedAt ? row.lastTestedAt.toISOString() : null,
    lastTestOk: row.lastTestOk,
    lastTestError: row.lastTestError,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listProviders(userId: string): Promise<AiProviderData[]> {
  const rows = await prisma.aiProvider.findMany({
    where: { userId },
    // 默认配置排最前，方便设置页直接看到当前生效项
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
  });
  return rows.map(toProviderData);
}

export async function createProvider(
  userId: string,
  input: ProviderCreateInput,
): Promise<AiProviderData> {
  const active = await prisma.aiProvider.count({ where: { userId } });
  if (active >= MAX_PROVIDERS) throw new AppError('AI_PROVIDER_LIMIT');

  assertProviderUrl(input.kind, input.baseUrl);

  /*
   * 第一条配置自动成为默认。
   * 否则解析链会跳过用户刚配好的模型直接回落到环境变量，
   * 表现是「配置测试通过、聊天却报上游不可用」——环境变量那台本地服务常常没启动。
   */
  const isDefault = input.isDefault === true || active === 0;

  const data = {
    userId,
    name: input.name,
    kind: input.kind,
    baseUrl: input.baseUrl,
    // 只有真的填了 Key 才加密；空字符串表示本地 / 免鉴权服务
    apiKeyEnc: input.apiKey ? sealSecret(input.apiKey) : '',
    model: input.model,
    isDefault,
  };

  if (!data.isDefault) {
    const created = await prisma.aiProvider.create({ data });
    return toProviderData(created);
  }

  // 设为默认必须互斥：清掉同用户其它默认项后再落库，放同一事务避免中途失败留下多个默认
  const created = await prisma.$transaction(async (tx) => {
    await tx.aiProvider.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
    return tx.aiProvider.create({ data });
  });
  return toProviderData(created);
}

export async function updateProvider(
  userId: string,
  id: string,
  patch: ProviderPatch,
): Promise<AiProviderData> {
  // 先取现有行：既做归属校验，也为了拼出修改后的实际 kind + baseUrl 再做安全校验
  const existing = await prisma.aiProvider.findFirst({ where: { id, userId } });
  if (!existing) throw new AppError('AI_PROVIDER_NOT_FOUND');

  const data: {
    name?: string;
    kind?: string;
    baseUrl?: string;
    model?: string;
    apiKeyEnc?: string;
    isDefault?: boolean;
  } = {};

  if (patch.name !== undefined) data.name = patch.name;
  if (patch.kind !== undefined) data.kind = patch.kind;
  if (patch.baseUrl !== undefined) data.baseUrl = patch.baseUrl;
  if (patch.model !== undefined) data.model = patch.model;

  // apiKey 语义：undefined = 不动；空字符串 = 清除；其它 = 覆盖
  if (patch.apiKey !== undefined) {
    data.apiKeyEnc = patch.apiKey === '' ? '' : sealSecret(patch.apiKey);
  }

  if (patch.kind !== undefined || patch.baseUrl !== undefined) {
    assertProviderUrl(
      patch.kind ?? normalizeKind(existing.kind),
      patch.baseUrl ?? existing.baseUrl,
    );
  }

  if (patch.isDefault === false) data.isDefault = false;

  if (patch.isDefault === true) {
    const result = await prisma.$transaction(async (tx) => {
      await tx.aiProvider.updateMany({
        where: { userId, isDefault: true, NOT: { id } },
        data: { isDefault: false },
      });
      return tx.aiProvider.updateMany({ where: { id, userId }, data: { ...data, isDefault: true } });
    });
    if (result.count === 0) throw new AppError('AI_PROVIDER_NOT_FOUND');
  } else if (Object.keys(data).length > 0) {
    const result = await prisma.aiProvider.updateMany({ where: { id, userId }, data });
    if (result.count === 0) throw new AppError('AI_PROVIDER_NOT_FOUND');
  }

  const updated = await prisma.aiProvider.findFirst({ where: { id, userId } });
  if (!updated) throw new AppError('AI_PROVIDER_NOT_FOUND');
  return toProviderData(updated);
}

export async function deleteProvider(userId: string, id: string): Promise<boolean> {
  const existing = await prisma.aiProvider.findFirst({ where: { id, userId } });
  if (!existing) throw new AppError('AI_PROVIDER_NOT_FOUND');

  const deleted = await prisma.aiProvider.deleteMany({ where: { id, userId } });
  if (deleted.count === 0) throw new AppError('AI_PROVIDER_NOT_FOUND');

  // 默认项被删后不能留下「没有默认」的空档：把最近创建的一个顶上
  if (existing.isDefault) {
    const next = await prisma.aiProvider.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    if (next) {
      await prisma.aiProvider.updateMany({
        where: { id: next.id, userId },
        data: { isDefault: true },
      });
    }
  }

  return true;
}

/**
 * 解析本轮实际使用的模型连接。
 *
 * 回落链：指定 providerId → 用户默认 Provider → 环境变量 → 抛 EnvError
 * 环境变量永远保底，这样没配任何 Provider 的老部署行为不变。
 */
export async function resolveAiProvider(
  userId: string,
  providerId?: string,
): Promise<ResolvedProvider> {
  const row = providerId
    ? await prisma.aiProvider.findFirst({ where: { id: providerId, userId } })
    : await prisma.aiProvider.findFirst({
        where: { userId, isDefault: true },
        orderBy: { updatedAt: 'desc' },
      });

  // 明确指定了某条配置却查不到，说明越权或已被删，直接报错，不能悄悄回落到别的模型
  if (providerId && !row) throw new AppError('AI_PROVIDER_NOT_FOUND');

  if (row) {
    const apiUrl = normalizeAiUrl(row.baseUrl);
    return {
      apiUrl,
      apiKey: row.apiKeyEnc ? (openSecret(row.apiKeyEnc) ?? '') : '',
      model: row.model,
      isLocal: isLocalUrl(apiUrl),
      providerName: row.name,
    };
  }

  const env = getAiEnv(); // 未配置时抛 EnvError，由调用方映射成 SERVER_MISCONFIGURED
  const apiUrl = normalizeAiUrl(env.AI_API_URL);
  return {
    apiUrl,
    apiKey: env.AI_API_KEY,
    model: env.AI_MODEL,
    isLocal: isLocalUrl(apiUrl),
    providerName: '环境变量',
  };
}

/**
 * 测试连接：只打 /models（大多数 OpenAI 兼容服务都有），10 秒超时。
 * 失败不抛异常——测试按钮需要把错误展示给用户，并落库留痕。
 */
export async function testProvider(userId: string, id: string): Promise<ProviderTestResult> {
  const config = await resolveAiProvider(userId, id);
  // baseUrl 已被 normalize 成 chat/completions，换成同前缀下的 /models
  const modelsUrl = config.apiUrl.replace(/\/chat\/completions$/, '/models');

  const startedAt = Date.now();
  let ok = false;
  let model: string | undefined;
  let error: string | undefined;

  try {
    const headers: Record<string, string> = {};
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

    const response = await fetch(modelsUrl, {
      headers,
      signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
    });
    const raw = await response.text();

    if (!response.ok) {
      error = `HTTP ${response.status}${raw ? `: ${raw}` : ''}`;
    } else {
      ok = true;
      try {
        const parsed = JSON.parse(raw) as { data?: { id?: unknown }[] };
        const first = parsed.data?.[0]?.id;
        model = typeof first === 'string' && first ? first : config.model;
      } catch {
        // 有的服务 /models 返回非 JSON，能 200 就算通，用配置里的模型名兜底
        model = config.model;
      }
    }
  } catch (cause) {
    const timedOut = cause instanceof DOMException && cause.name === 'TimeoutError';
    error = timedOut ? '请求超时（10s）' : cause instanceof Error ? cause.message : '未知错误';
  }

  const latencyMs = Date.now() - startedAt;
  const truncated = error ? error.slice(0, TEST_ERROR_MAX) : undefined;

  // 只记录测试结果，绝不把 Key 写进 lastTestError / 日志
  await prisma.aiProvider.updateMany({
    where: { id, userId },
    data: {
      lastTestedAt: new Date(),
      lastTestOk: ok,
      lastTestError: ok ? null : (truncated ?? '未知错误'),
    },
  });

  return {
    ok,
    latencyMs,
    model: ok ? (model ?? config.model) : undefined,
    error: ok ? undefined : truncated,
  };
}
