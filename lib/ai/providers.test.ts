import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiProvider } from '@prisma/client';
import { AppError } from '../errors';
import { sealSecret } from './crypto';

/**
 * providers.ts 直接依赖 Prisma，而项目单测不连数据库：
 * 这里把 ../db 换成一个可编程的假 client，事务按「直接调用回调」模拟。
 */
const db = vi.hoisted(() => ({
  aiProvider: {
    count: vi.fn(),
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  $transaction: vi.fn(),
}));

vi.mock('../db', () => ({ prisma: db }));

/** 只替换 getAiEnv：normalizeAiUrl / isLocalUrl 仍需真实实现 */
const envMock = vi.hoisted(() => ({ getAiEnv: vi.fn() }));
vi.mock('../env', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../env')>();
  return { ...actual, getAiEnv: envMock.getAiEnv };
});

const {
  MAX_PROVIDERS,
  createProvider,
  deleteProvider,
  resolveAiProvider,
  testProvider,
  toProviderData,
  updateProvider,
} = await import('./providers');

const MASTER_KEY = Buffer.alloc(32, 9).toString('base64');

function row(overrides: Record<string, unknown> = {}): AiProvider {
  const now = new Date('2026-11-25T08:00:00.000Z');
  return {
    id: 'p1',
    userId: 'u1',
    name: 'DeepSeek',
    kind: 'cloud',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKeyEnc: '',
    model: 'deepseek-chat',
    isDefault: false,
    createdAt: now,
    updatedAt: now,
    lastTestedAt: null,
    lastTestOk: null,
    lastTestError: null,
    ...overrides,
  } as AiProvider;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('SECRETS_KEY', MASTER_KEY);
  db.$transaction.mockImplementation(async (arg: unknown) => {
    if (typeof arg === 'function') return (arg as (tx: typeof db) => unknown)(db);
    return Promise.all(arg as Promise<unknown>[]);
  });
  db.aiProvider.updateMany.mockResolvedValue({ count: 1 });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('toProviderData', () => {
  it('Key 只回末四位；解密失败给占位符；没有 Key 给空串', () => {
    expect(toProviderData(row({ apiKeyEnc: sealSecret('sk-1234567890abcd') })).apiKeyHint).toBe(
      '••••abcd',
    );
    expect(toProviderData(row({ apiKeyEnc: 'broken.data' })).apiKeyHint).toBe('••••');
    expect(toProviderData(row()).apiKeyHint).toBe('');
  });

  it('时间字段转 ISO，kind 收敛到合法枚举', () => {
    const data = toProviderData(row({ kind: 'weird' }));
    expect(data.kind).toBe('cloud');
    expect(data.createdAt).toBe('2026-11-25T08:00:00.000Z');
    expect(data.lastTestedAt).toBeNull();
  });
});

describe('resolveAiProvider 回落链', () => {
  it('默认 Provider 优先于环境变量', async () => {
    db.aiProvider.findFirst.mockResolvedValue(row({ isDefault: true }));
    envMock.getAiEnv.mockReturnValue({
      AI_API_URL: 'http://127.0.0.1:11434/v1/chat/completions',
      AI_API_KEY: '',
      AI_MODEL: 'qwen',
    });

    const resolved = await resolveAiProvider('u1');

    expect(resolved).toEqual({
      apiUrl: 'https://api.deepseek.com/v1/chat/completions',
      apiKey: '',
      model: 'deepseek-chat',
      isLocal: false,
      providerName: 'DeepSeek',
    });
    expect(envMock.getAiEnv).not.toHaveBeenCalled();
  });

  it('没有默认 Provider 时回落到环境变量', async () => {
    db.aiProvider.findFirst.mockResolvedValue(null);
    envMock.getAiEnv.mockReturnValue({
      AI_API_URL: 'http://127.0.0.1:11434/v1',
      AI_API_KEY: '',
      AI_MODEL: 'qwen2.5-7b',
    });

    const resolved = await resolveAiProvider('u1');

    expect(resolved.apiUrl).toBe('http://127.0.0.1:11434/v1/chat/completions');
    expect(resolved.model).toBe('qwen2.5-7b');
    expect(resolved.isLocal).toBe(true);
  });

  it('指定 providerId 查不到时报 AI_PROVIDER_NOT_FOUND，不静默回落', async () => {
    db.aiProvider.findFirst.mockResolvedValue(null);

    await expect(resolveAiProvider('u1', 'missing')).rejects.toMatchObject({
      code: 'AI_PROVIDER_NOT_FOUND',
    });
    expect(envMock.getAiEnv).not.toHaveBeenCalled();
  });

  it('指定 providerId 命中时使用该配置并带出解密后的 Key', async () => {
    db.aiProvider.findFirst.mockResolvedValue(
      row({ kind: 'local', baseUrl: 'http://127.0.0.1:8080', apiKeyEnc: sealSecret('local-key') }),
    );

    const resolved = await resolveAiProvider('u1', 'p1');

    expect(resolved.apiUrl).toBe('http://127.0.0.1:8080/v1/chat/completions');
    expect(resolved.apiKey).toBe('local-key');
    expect(resolved.isLocal).toBe(true);
  });
});

describe('createProvider', () => {
  const input = {
    name: 'DeepSeek',
    kind: 'cloud' as const,
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-abcdefgh1234',
    model: 'deepseek-chat',
  };

  it('达到上限 5 个时拒绝', async () => {
    db.aiProvider.count.mockResolvedValue(MAX_PROVIDERS);

    await expect(createProvider('u1', input)).rejects.toMatchObject({
      code: 'AI_PROVIDER_LIMIT',
    });
    expect(db.aiProvider.create).not.toHaveBeenCalled();
  });

  it('云端 http 地址被 URL 守卫拒绝', async () => {
    db.aiProvider.count.mockResolvedValue(0);

    await expect(
      createProvider('u1', { ...input, baseUrl: 'http://api.deepseek.com/v1' }),
    ).rejects.toMatchObject({ code: 'AI_PROVIDER_INVALID_URL' });
  });

  it('apiKey 加密后落库，不回传明文', async () => {
    db.aiProvider.count.mockResolvedValue(0);
    db.aiProvider.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
      row(data),
    );

    const created = await createProvider('u1', input);

    const written = db.aiProvider.create.mock.calls[0][0].data as Record<string, unknown>;
    expect(written.apiKeyEnc).toEqual(expect.any(String));
    expect(written.apiKeyEnc).not.toBe(input.apiKey);
    expect(created.apiKeyHint).toBe('••••1234');
  });

  it('第一条配置自动成为默认，避免回落环境变量', async () => {
    db.aiProvider.count.mockResolvedValue(0);
    db.aiProvider.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
      row(data),
    );

    const created = await createProvider('u1', input);

    const written = db.aiProvider.create.mock.calls[0][0].data as Record<string, unknown>;
    expect(written.isDefault).toBe(true);
    expect(created.isDefault).toBe(true);
    // 走事务路径，清掉可能残留的其它默认项
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  it('已有配置时新建不抢占默认', async () => {
    db.aiProvider.count.mockResolvedValue(1);
    db.aiProvider.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
      row(data),
    );

    const created = await createProvider('u1', input);

    const written = db.aiProvider.create.mock.calls[0][0].data as Record<string, unknown>;
    expect(written.isDefault).toBe(false);
    expect(created.isDefault).toBe(false);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('isDefault=true 时事务内清掉其它默认项', async () => {
    // 用非零基数，确保走的是显式 isDefault 分支，而不是「第一条自动默认」
    db.aiProvider.count.mockResolvedValue(2);
    db.aiProvider.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
      row(data),
    );

    await createProvider('u1', { ...input, isDefault: true });

    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.aiProvider.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', isDefault: true },
      data: { isDefault: false },
    });
    const written = db.aiProvider.create.mock.calls[0][0].data as Record<string, unknown>;
    expect(written.isDefault).toBe(true);
  });
});

describe('updateProvider', () => {
  it('apiKey 传空串表示清除，写成空字符串', async () => {
    db.aiProvider.findFirst
      .mockResolvedValueOnce(row({ apiKeyEnc: sealSecret('sk-old') }))
      .mockResolvedValueOnce(row({ apiKeyEnc: '' }));

    const updated = await updateProvider('u1', 'p1', { apiKey: '' });

    const patch = db.aiProvider.updateMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    };
    expect(patch.where).toEqual({ id: 'p1', userId: 'u1' });
    expect(patch.data.apiKeyEnc).toBe('');
    expect(updated.apiKeyHint).toBe('');
  });

  it('apiKey 为 undefined 时不动原密文', async () => {
    db.aiProvider.findFirst
      .mockResolvedValueOnce(row({ apiKeyEnc: sealSecret('sk-keep') }))
      .mockResolvedValueOnce(row({ apiKeyEnc: sealSecret('sk-keep') }));

    await updateProvider('u1', 'p1', { name: '新的名字' });

    const patch = db.aiProvider.updateMany.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(patch.data.name).toBe('新的名字');
    expect('apiKeyEnc' in patch.data).toBe(false);
  });

  it('isDefault=true 时互斥：先清其它默认再做单条更新', async () => {
    db.aiProvider.findFirst
      .mockResolvedValueOnce(row())
      .mockResolvedValueOnce(row({ isDefault: true }));

    await updateProvider('u1', 'p1', { isDefault: true });

    expect(db.aiProvider.updateMany).toHaveBeenNthCalledWith(1, {
      where: { userId: 'u1', isDefault: true, NOT: { id: 'p1' } },
      data: { isDefault: false },
    });
    expect(db.aiProvider.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: 'p1', userId: 'u1' },
      data: { isDefault: true },
    });
  });

  it('归属校验失败报 AI_PROVIDER_NOT_FOUND', async () => {
    db.aiProvider.findFirst.mockResolvedValue(null);

    await expect(updateProvider('u1', 'p1', { name: 'x' })).rejects.toMatchObject({
      code: 'AI_PROVIDER_NOT_FOUND',
    });
    expect(db.aiProvider.updateMany).not.toHaveBeenCalled();
  });

  it('改地址时按新 kind 重新做 URL 校验', async () => {
    db.aiProvider.findFirst.mockResolvedValueOnce(row());

    await expect(
      updateProvider('u1', 'p1', { baseUrl: 'http://127.0.0.1:8080' }),
    ).rejects.toMatchObject({ code: 'AI_PROVIDER_INVALID_URL' });
  });
});

describe('deleteProvider', () => {
  it('删掉默认项后把最近创建的一个设为默认', async () => {
    db.aiProvider.findFirst
      .mockResolvedValueOnce(row({ id: 'p1', isDefault: true }))
      .mockResolvedValueOnce(row({ id: 'p2', isDefault: false }));
    db.aiProvider.deleteMany.mockResolvedValue({ count: 1 });

    const deleted = await deleteProvider('u1', 'p1');

    expect(deleted).toBe(true);
    expect(db.aiProvider.deleteMany).toHaveBeenCalledWith({ where: { id: 'p1', userId: 'u1' } });
    expect(db.aiProvider.updateMany).toHaveBeenCalledWith({
      where: { id: 'p2', userId: 'u1' },
      data: { isDefault: true },
    });
  });

  it('删除非默认项时不改其它配置', async () => {
    db.aiProvider.findFirst.mockResolvedValueOnce(row({ id: 'p3', isDefault: false }));
    db.aiProvider.deleteMany.mockResolvedValue({ count: 1 });

    await deleteProvider('u1', 'p3');

    expect(db.aiProvider.updateMany).not.toHaveBeenCalled();
  });

  it('不属于当前用户时报 AI_PROVIDER_NOT_FOUND', async () => {
    db.aiProvider.findFirst.mockResolvedValue(null);

    await expect(deleteProvider('u1', 'p9')).rejects.toBeInstanceOf(AppError);
    expect(db.aiProvider.deleteMany).not.toHaveBeenCalled();
  });
});

describe('testProvider', () => {
  it('成功时取上游返回的模型名并写回测试结果', async () => {
    db.aiProvider.findFirst.mockResolvedValue(row({ id: 'p1' }));
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: 'deepseek-reasoner' }] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await testProvider('u1', 'p1');

    expect(fetchMock.mock.calls[0][0]).toBe('https://api.deepseek.com/v1/models');
    expect(result.ok).toBe(true);
    expect(result.model).toBe('deepseek-reasoner');
    const update = db.aiProvider.updateMany.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(update.data.lastTestOk).toBe(true);
    expect(update.data.lastTestError).toBeNull();

    vi.unstubAllGlobals();
  });

  it('失败不抛异常，错误信息截断到 200 字并落库', async () => {
    db.aiProvider.findFirst.mockResolvedValue(row({ id: 'p1' }));
    const longBody = 'x'.repeat(500);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(longBody, { status: 500 })),
    );

    const result = await testProvider('u1', 'p1');

    expect(result.ok).toBe(false);
    expect(result.error).toBeDefined();
    expect(result.error!.length).toBeLessThanOrEqual(200);
    const update = db.aiProvider.updateMany.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(update.data.lastTestOk).toBe(false);
    expect((update.data.lastTestError as string).length).toBeLessThanOrEqual(200);

    vi.unstubAllGlobals();
  });
});
