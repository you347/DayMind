import { describe, expect, it, vi } from 'vitest';
import {
  buildReminderPayload,
  isReminderDue,
  processDueReminders,
  type ProcessReminderDeps,
  type PushSubscriptionRow,
  type ReminderTaskRow,
} from './core';

const NOW = Date.parse('2026-12-15T12:00:00.000Z');

function makeTask(overrides: Partial<ReminderTaskRow> = {}): ReminderTaskRow {
  return {
    id: 'task-1',
    userId: 'user-1',
    title: '喝水',
    time: '20:00',
    reminderAt: '2026-12-15T11:59:00.000Z',
    reminderNotifiedFor: null,
    completed: false,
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

function makeDeps(overrides: Partial<ProcessReminderDeps> = {}): ProcessReminderDeps {
  return {
    now: NOW,
    findCandidates: vi.fn().mockResolvedValue([makeTask()]),
    findSubscriptions: vi.fn().mockResolvedValue([makeSub()]),
    claim: vi.fn().mockResolvedValue(true),
    send: vi.fn().mockResolvedValue(undefined),
    markSuccess: vi.fn().mockResolvedValue(undefined),
    markFailure: vi.fn().mockResolvedValue(undefined),
    removeSubscription: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('isReminderDue', () => {
  it('到点后窗口内且未推送过 → 到期', () => {
    expect(isReminderDue(makeTask(), NOW)).toBe(true);
  });

  it('已完成 / 未到点 / 超过补发窗口 / 已推送过同一时间 → 不到期', () => {
    expect(isReminderDue(makeTask({ completed: true }), NOW)).toBe(false);
    expect(isReminderDue(makeTask({ reminderAt: '2026-12-15T12:05:00.000Z' }), NOW)).toBe(false);
    expect(isReminderDue(makeTask({ reminderAt: '2026-12-15T11:00:00.000Z' }), NOW)).toBe(false);
    expect(
      isReminderDue(
        makeTask({ reminderAt: '2026-12-15T11:59:00.000Z', reminderNotifiedFor: '2026-12-15T11:59:00.000Z' }),
        NOW,
      ),
    ).toBe(false);
    expect(isReminderDue(makeTask({ reminderAt: null }), NOW)).toBe(false);
    expect(isReminderDue(makeTask({ reminderAt: 'not-a-date' }), NOW)).toBe(false);
  });

  it('提醒时间改到新值后重新到期', () => {
    expect(
      isReminderDue(
        makeTask({ reminderAt: '2026-12-15T11:55:00.000Z', reminderNotifiedFor: '2026-12-15T11:59:00.000Z' }),
        NOW,
      ),
    ).toBe(true);
  });
});

describe('buildReminderPayload', () => {
  it('生成包含任务标题、时间、tag 与跳转路径的载荷', () => {
    expect(buildReminderPayload(makeTask())).toEqual({
      title: 'DayMind 提醒',
      body: '该做「喝水」了（20:00）',
      tag: 'daymind-task-task-1',
      taskId: 'task-1',
      url: '/',
      kind: 'reminder',
    });
  });
});

describe('processDueReminders', () => {
  it('向任务所有订阅设备投递并标记成功', async () => {
    const deps = makeDeps({
      findSubscriptions: vi
        .fn()
        .mockResolvedValue([makeSub(), makeSub({ id: 'sub-2', endpoint: 'https://push.example.com/2' })]),
    });
    const result = await processDueReminders(deps);

    expect(result).toEqual({ claimed: 1, sent: 2, failed: 0, removed: 0 });
    expect(deps.claim).toHaveBeenCalledTimes(1);
    expect(deps.send).toHaveBeenCalledTimes(2);
    expect(deps.markSuccess).toHaveBeenCalledWith('sub-1');
    expect(deps.markSuccess).toHaveBeenCalledWith('sub-2');
    expect(deps.removeSubscription).not.toHaveBeenCalled();
  });

  it('没有订阅设备时不认领，留待用户订阅后在窗口内补发', async () => {
    const deps = makeDeps({ findSubscriptions: vi.fn().mockResolvedValue([]) });
    const result = await processDueReminders(deps);

    expect(result).toEqual({ claimed: 0, sent: 0, failed: 0, removed: 0 });
    expect(deps.claim).not.toHaveBeenCalled();
    expect(deps.send).not.toHaveBeenCalled();
  });

  it('认领失败（其它实例已处理）时跳过发送', async () => {
    const deps = makeDeps({ claim: vi.fn().mockResolvedValue(false) });
    const result = await processDueReminders(deps);

    expect(result.sent).toBe(0);
    expect(deps.send).not.toHaveBeenCalled();
  });

  it('跳过不到期的任务', async () => {
    const deps = makeDeps({
      findCandidates: vi.fn().mockResolvedValue([makeTask({ reminderNotifiedFor: '2026-12-15T11:59:00.000Z' })]),
    });
    const result = await processDueReminders(deps);

    expect(result).toEqual({ claimed: 0, sent: 0, failed: 0, removed: 0 });
    expect(deps.findSubscriptions).not.toHaveBeenCalled();
  });

  it('404/410 立即清理失效订阅', async () => {
    const error = Object.assign(new Error('Gone'), { statusCode: 410 });
    const deps = makeDeps({ send: vi.fn().mockRejectedValue(error) });
    const result = await processDueReminders(deps);

    expect(result).toMatchObject({ claimed: 1, sent: 0, failed: 1, removed: 1 });
    expect(deps.removeSubscription).toHaveBeenCalledWith('sub-1');
    expect(deps.markFailure).not.toHaveBeenCalled();
  });

  it('临时错误累计失败次数，达到上限后清理订阅', async () => {
    const error = Object.assign(new Error('Server Error'), { statusCode: 500 });
    const deps = makeDeps({
      findSubscriptions: vi.fn().mockResolvedValue([makeSub({ failureCount: 4 })]),
      send: vi.fn().mockRejectedValue(error),
    });
    const result = await processDueReminders(deps);

    expect(result).toMatchObject({ failed: 1, removed: 1 });
    expect(deps.removeSubscription).toHaveBeenCalledWith('sub-1');

    const deps2 = makeDeps({
      findSubscriptions: vi.fn().mockResolvedValue([makeSub({ failureCount: 1 })]),
      send: vi.fn().mockRejectedValue(error),
    });
    const result2 = await processDueReminders(deps2);
    expect(result2).toMatchObject({ failed: 1, removed: 0 });
    expect(deps2.markFailure).toHaveBeenCalledWith('sub-1', 2);
  });
});
