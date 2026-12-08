import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskData } from '../../app/types';

const db = vi.hoisted(() => ({
  task: { deleteMany: vi.fn(), create: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('../db', () => ({ prisma: db }));

import { persistPlan } from './plan';

function task(overrides: Partial<TaskData> = {}): TaskData {
  return {
    id: 't1',
    date: '2026-11-29',
    time: '09:00',
    title: '写周报',
    desc: '',
    color: 'blue',
    icon: 'Briefcase',
    completed: false,
    priority: 'high',
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.task.deleteMany.mockReturnValue({ op: 'delete' });
  db.task.create.mockImplementation((args: unknown) => ({ op: 'create', args }));
  db.$transaction.mockResolvedValue([]);
});

describe('persistPlan', () => {
  it('只清理当天普通任务，保留重复任务条目', async () => {
    await persistPlan('u1', [task()], '2026-11-29');

    expect(db.task.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1', date: '2026-11-29', repeatRule: 'none' },
    });
  });

  it('任务写入时补齐日期、来源与可空字段', async () => {
    await persistPlan('u1', [task()], '2026-11-29');

    expect(db.task.create).toHaveBeenCalledWith({
      data: {
        id: 't1',
        userId: 'u1',
        date: '2026-11-29',
        time: '09:00',
        title: '写周报',
        desc: '',
        color: 'blue',
        icon: 'Briefcase',
        duration: null,
        location: null,
        completed: false,
        priority: 'high',
        estimatedMinutes: null,
        reminderAt: null,
        source: 'ai',
      },
    });
  });

  it('保留计划里的可选字段，并把删除与创建放进同一个事务', async () => {
    const plan = [
      task({
        id: 't2',
        time: '15:00',
        title: '评审',
        duration: '30 分钟',
        location: '会议室',
        estimatedMinutes: 30,
        reminderAt: '2026-11-29T14:50',
      }),
    ];

    const returned = await persistPlan('u1', plan, '2026-11-29');

    const createArg = db.task.create.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(createArg.data.duration).toBe('30 分钟');
    expect(createArg.data.location).toBe('会议室');
    expect(createArg.data.estimatedMinutes).toBe(30);
    expect(createArg.data.reminderAt).toBe('2026-11-29T14:50');
    expect(db.$transaction).toHaveBeenCalledWith([{ op: 'delete' }, expect.objectContaining({ op: 'create' })]);
    expect(returned).toBe(plan);
  });

  it('计划为空时只删除当天普通任务', async () => {
    await persistPlan('u1', [], '2026-11-29');

    expect(db.task.create).not.toHaveBeenCalled();
    expect(db.$transaction).toHaveBeenCalledWith([{ op: 'delete' }]);
  });
});
