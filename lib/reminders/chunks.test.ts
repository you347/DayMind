import { describe, expect, it, vi } from 'vitest';
import {
  buildChunkPayload,
  listDueChunkNodes,
  processDueChunkReminders,
  type ChunkTaskRow,
  type ProcessChunkDeps,
} from './chunks';
import type { PushSubscriptionRow } from './core';

const NOW = Date.parse('2026-12-15T12:00:00.000Z');

/** 创建于 60 分钟前、预计 100 分钟：5%(5m)/10%(10m)/25%(25m)/50%(50m) 节点都已到点且都在 10 分钟窗口内 */
function makeTask(createdMinutesAgo = 60, overrides: Partial<ChunkTaskRow> = {}): ChunkTaskRow {
  return {
    id: 'task-c1',
    userId: 'user-1',
    title: '写报告',
    time: '11:00',
    completed: false,
    estimatedMinutes: 100,
    createdAt: new Date(NOW - createdMinutesAgo * 60_000),
    ...overrides,
  };
}

function makeSub(overrides: Partial<PushSubscriptionRow> = {}): PushSubscriptionRow {
  return {
    id: 'sub-1',
    userId: 'user-1',
    kind: 'webpush',
    endpoint: 'https://push.example.com/1',
    p256dh: 'p256dh',
    auth: 'auth',
    failureCount: 0,
    ...overrides,
  };
}

function makeDeps(overrides: Partial<ProcessChunkDeps> = {}): ProcessChunkDeps {
  const claimed: number[] = [];
  const deps: ProcessChunkDeps = {
    now: NOW,
    findCandidates: vi.fn().mockResolvedValue([makeTask()]),
    findDeliveredPercents: vi.fn().mockResolvedValue(new Set<number>()),
    claim: vi.fn().mockImplementation(async (_task: ChunkTaskRow, percent: number) => {
      claimed.push(percent);
      return true;
    }),
    findSubscriptions: vi.fn().mockResolvedValue([makeSub()]),
    send: vi.fn().mockResolvedValue(undefined),
    markSuccess: vi.fn().mockResolvedValue(undefined),
    markFailure: vi.fn().mockResolvedValue(undefined),
    removeSubscription: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  return deps;
}

describe('listDueChunkNodes', () => {
  it('只返回到点节点，并按 dueAt 升序', () => {
    const nodes = listDueChunkNodes(makeTask(60), NOW);
    expect(nodes.map((node) => node.percent)).toEqual([5, 10, 25, 50]);
    // 60 分钟前创建、预计 100 分钟：5/10/25/50 分钟节点都已到点，只有 10 分钟内的 50% 节点还在补发窗口
    expect(nodes.map((node) => node.active)).toEqual([false, false, false, true]);
  });

  it('创建 30 分钟只到 5/10/25 节点；超过 10 分钟窗口的标记为过期', () => {
    const nodes = listDueChunkNodes(makeTask(30), NOW);
    // 预计 100 分钟：5m/10m/25m 到点；5m 节点已过期（25 分钟前），10m 过期（20 分钟前），25m 在 5 分钟窗口内
    expect(nodes.map((node) => node.percent)).toEqual([5, 10, 25]);
    expect(nodes.map((node) => node.active)).toEqual([false, false, true]);
  });

  it('已完成 / 无预计时长 / 超过 24 小时 → 空', () => {
    expect(listDueChunkNodes(makeTask(60, { completed: true }), NOW)).toEqual([]);
    expect(listDueChunkNodes(makeTask(60, { estimatedMinutes: null }), NOW)).toEqual([]);
    expect(listDueChunkNodes(makeTask(60 * 25), NOW)).toEqual([]);
  });
});

describe('buildChunkPayload', () => {
  it('文案包含已进行与预计分钟数', () => {
    const task = makeTask(60);
    const node = { percent: 50, dueAt: NOW - 10 * 60_000, active: true };
    expect(buildChunkPayload(task, node, NOW)).toEqual({
      title: 'DayMind 进度提醒',
      body: '「写报告」已进行 60 分钟（预计 100 分钟），还没完成哦',
      tag: 'daymind-chunk-task-c1-50',
      taskId: 'task-c1',
      url: '/',
      kind: 'progress',
    });
  });
});

describe('processDueChunkReminders', () => {
  it('认领最新到点节点并推送，更早的节点直接记账不重复推送', async () => {
    const deps = makeDeps();
    const result = await processDueChunkReminders(deps);

    expect(result).toEqual({ claimed: 1, sent: 1, failed: 0, removed: 0 });
    expect(deps.claim).toHaveBeenCalledWith(expect.objectContaining({ id: 'task-c1' }), 50);
    for (const percent of [5, 10, 25]) {
      expect(deps.claim).toHaveBeenCalledWith(expect.objectContaining({ id: 'task-c1' }), percent);
    }
    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(deps.send).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'sub-1' }),
      expect.objectContaining({ kind: 'progress', tag: 'daymind-chunk-task-c1-50' }),
    );
  });

  it('已投递过的节点跳过', async () => {
    const deps = makeDeps({
      findDeliveredPercents: vi.fn().mockResolvedValue(new Set([5, 10, 25, 50])),
    });
    const result = await processDueChunkReminders(deps);
    expect(result).toEqual({ claimed: 0, sent: 0, failed: 0, removed: 0 });
    expect(deps.claim).not.toHaveBeenCalled();
  });

  it('认领冲突（其它实例已处理）时不发送也不记账更早节点', async () => {
    const deps = makeDeps({ claim: vi.fn().mockResolvedValue(false) });
    const result = await processDueChunkReminders(deps);
    expect(result.sent).toBe(0);
    expect(deps.claim).toHaveBeenCalledTimes(1);
    expect(deps.send).not.toHaveBeenCalled();
  });

  it('没有订阅设备且节点仍在窗口内时不认领', async () => {
    const deps = makeDeps({ findSubscriptions: vi.fn().mockResolvedValue([]) });
    const result = await processDueChunkReminders(deps);
    expect(result).toEqual({ claimed: 0, sent: 0, failed: 0, removed: 0 });
    expect(deps.claim).not.toHaveBeenCalled();
  });

  it('最新节点也已过期时只记账不推送', async () => {
    const deps = makeDeps({
      now: NOW + 30 * 60_000,
      // 创建 60 分钟前 + now 推后 30 分钟 → 90 分钟，所有节点过期
    });
    const result = await processDueChunkReminders(deps);
    expect(result).toEqual({ claimed: 0, sent: 0, failed: 0, removed: 0 });
    expect(deps.send).not.toHaveBeenCalled();
    expect(deps.claim).toHaveBeenCalledTimes(4);
  });
});
