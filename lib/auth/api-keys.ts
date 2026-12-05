import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '../db';
import { AppError } from '../errors';
import type { AuthUser } from './session';

/**
 * API Key：给外部智能体系统用的长期凭证。
 *
 * - 格式 `dmak_` + 32 字节随机 base64url，库里只存 SHA-256 摘要；
 * - 明文只在创建响应里返回一次，之后任何接口都不回显；
 * - 吊销用 revokedAt 软删除，保留审计痕迹；
 * - 每个用户最多 5 把活跃 key，避免无限膨胀。
 */

export const API_KEY_PREFIX = 'dmak_';
export const MAX_ACTIVE_API_KEYS = 5;

/**
 * Key 的能力边界：
 * - read：只能读，适合只做展示/汇总的 agent；
 * - write（默认）：读写业务数据，但不能导出全量数据、不能管理 Key；
 * - admin：额外允许导出。任何 Bearer Key 都不允许签发/吊销 Key（防提权）。
 */
export const API_KEY_SCOPES = ['read', 'write', 'admin'] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

/** 库里的值可能是手工写入的脏数据，统一收敛到合法枚举 */
export function normalizeScope(value: unknown): ApiKeyScope {
  return value === 'read' || value === 'admin' ? value : 'write';
}

export interface ApiKeySummary {
  id: string;
  name: string;
  prefix: string;
  scope: ApiKeyScope;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

/** Bearer 鉴权结果：用户身份 + 这把 key 被授予的能力 */
export interface ApiKeyIdentity {
  user: AuthUser;
  scope: ApiKeyScope;
  keyId: string;
}

export function hashApiKey(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function isApiKeyToken(value: string): boolean {
  return value.startsWith(API_KEY_PREFIX);
}

function generateToken(): { token: string; tokenHash: string; prefix: string } {
  const token = `${API_KEY_PREFIX}${randomBytes(32).toString('base64url')}`;
  return {
    token,
    tokenHash: hashApiKey(token),
    // 只保留前缀 + 6 位，足够用户辨认是哪把 key，又不泄露可用凭据
    prefix: token.slice(0, API_KEY_PREFIX.length + 6),
  };
}

export async function createApiKey(
  userId: string,
  name: string,
  scope: ApiKeyScope = 'write',
): Promise<{ token: string; record: ApiKeySummary }> {
  const active = await prisma.apiKey.count({ where: { userId, revokedAt: null } });
  if (active >= MAX_ACTIVE_API_KEYS) {
    throw new AppError('API_KEY_LIMIT');
  }

  const { token, tokenHash, prefix } = generateToken();
  const record = await prisma.apiKey.create({
    data: { userId, name, tokenHash, prefix, scope },
  });

  return {
    token,
    record: {
      id: record.id,
      name: record.name,
      prefix: record.prefix,
      scope: normalizeScope(record.scope),
      createdAt: record.createdAt,
      lastUsedAt: record.lastUsedAt,
      revokedAt: record.revokedAt,
    },
  };
}

export async function listApiKeys(userId: string): Promise<ApiKeySummary[]> {
  const rows = await prisma.apiKey.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    scope: normalizeScope(row.scope),
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt,
  }));
}

export async function revokeApiKey(userId: string, id: string): Promise<boolean> {
  const result = await prisma.apiKey.updateMany({
    where: { id, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count > 0;
}

/**
 * 解析 Bearer 令牌：不存在、已吊销统一返回 null（不区分原因，防探测）。
 * 命中后异步更新 lastUsedAt，失败不影响本次请求。
 */
export async function resolveApiKeyUser(token: string): Promise<ApiKeyIdentity | null> {
  if (!isApiKeyToken(token)) return null;

  const record = await prisma.apiKey.findUnique({
    where: { tokenHash: hashApiKey(token) },
    include: { user: true },
  });
  if (!record || record.revokedAt) return null;

  void prisma.apiKey
    .update({ where: { id: record.id }, data: { lastUsedAt: new Date() } })
    .catch(() => undefined);

  return {
    user: {
      id: record.user.id,
      username: record.user.username,
      email: record.user.email,
      displayName: record.user.displayName,
      emailVerified: record.user.emailVerified,
    },
    scope: normalizeScope(record.scope),
    keyId: record.id,
  };
}
