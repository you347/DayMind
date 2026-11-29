import { beforeEach, describe, expect, it, vi } from 'vitest';

const tx = vi.hoisted(() => ({
  task: { create: vi.fn(), findUniqueOrThrow: vi.fn() },
  subtask: { createMany: vi.fn() },
  taskDeletion: { delete: vi.fn() },
}));

const db = vi.hoisted(() => ({
  taskDeletion: { findMany: vi.fn(), delete: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('../db', () => ({
  prisma: db,
  TASK_WITH_SUBTASKS_INCLUDE: { subtasks: true },
}));

import { restoreDeletedTasks } from './undo';

const NOW = new Date('2026-11-29T02:00:00.000Z');

const SNAPSHOT = {
  id: 't1',
  date: '2026-11-29',
  time: '09:00',
  title: '写周报',
  desc: '',
  color: 'blue',
  icon: 'FileText',
  duration: null,
  location: null,
  completed: false,
  priority: 'medium',
  estimatedMinutes: null,
  reminderAt: null,
  source: 'user',
  repeatRule: 'none',
  createdAt: '2026-11-29T01:00:00.000Z',
  subtasks: [{ id: 's1', title: '列提纲', completed: true, position: 0 }],
};

function record(overrides: Record<string, unknown> = {}) {
  return {
    id: 'undo1',
    userId: 'u1',
    taskId: 't1',
    title: '写周报',
    snapshot: JSON.stringify(SNAPSHOT),
    createdAt: new Date('2026-11-29T01:30:00.000Z'),
    expiresAt: new Date('2026-11-29T02:10:00.000Z'),
    ...overrides,
  };
}

function fakeTask() {
  return {
    id: 't1',
    userId: 'u1',
    date: '2026-11-29',
    time: '09:00',
    title: '写周报',
    desc: '',
    color: 'blue',
    icon: 'FileText',
    duration: null,
    location: null,
    completed: false,
    priority: 'medium',
    estimatedMinutes: null,
    reminderAt: null,
    source: 'user',
    repeatRule: 'none',
    createdAt: new Date('2026-11-29T01:00:00.000Z'),
    updatedAt: new Date('2026-11-29T02:00:00.000Z'),
    subtasks: [
      {
        id: 's1',
        taskId: 't1',
        title: '列提纲',
        completed: true,
        position: 0,
        createdAt: new Date('2026-11-29T01:00:00.000Z'),
      },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.taskDeletion.findMany.mockResolvedValue([]);
  db.taskDeletion.delete.mockResolvedValue({});
  db.$transaction.mockImplementation(async (fn: (client: typeof tx) => unknown) => fn(tx));
  tx.task.create.mockResolvedValue({ id: 't1' });
  tx.task.findUniqueOrThrow.mockResolvedValue(fakeTask());
  tx.subtask.createMany.mockResolvedValue({ count: 1 });
  tx.taskDeletion.delete.mockResolvedValue({});
});

describe('restoreDeletedTasks', () => {
  it('恢复有效快照：原 id、字段与子任务一起写回', async () => {
    db.taskDeletion.findMany.mockResolvedValue([record()]);

    const result = await restoreDeletedTasks('u1', ['undo1'], NOW);

    expect(db.taskDeletion.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['undo1'] }, userId: 'u1' },
    });
    expect(tx.task.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        id: 't1',
        userId: 'u1',
        title: '写周报',
        createdAt: new Date('2026-11-29T01:00:00.000Z'),
      }),
    });
    expect(tx.subtask.createMany).toHaveBeenCalledWith({
      data: [{ id: 's1', taskId: 't1', title: '列提纲', completed: true, position: 0 }],
    });
    expect(tx.taskDeletion.delete).toHaveBeenCalledWith({ where: { id: 'undo1' } });
    expect(result).toMatchObject({ restored: 1, skipped: 0, expired: 0, missing: 0 });
    expect(result.tasks).toEqual([
      expect.objectContaining({ id: 't1', title: '写周报', subtasks: [expect.objectContaining({ id: 's1' })] }),
    ]);
  });

  it('过期记录直接清理，不进入恢复事务', async () => {
    db.taskDeletion.findMany.mockResolvedValue([
      record({ expiresAt: new Date('2026-11-29T01:00:00.000Z') }),
    ]);

    const result = await restoreDeletedTasks('u1', ['undo1'], NOW);

    expect(db.taskDeletion.delete).toHaveBeenCalledWith({ where: { id: 'undo1' } });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(result).toMatchObject({ restored: 0, skipped: 1, expired: 1, missing: 0 });
  });

  it('token 去重并统计缺失数量', async () => {
    const result = await restoreDeletedTasks('u1', ['a', 'a', 'b'], NOW);

    expect(db.taskDeletion.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['a', 'b'] }, userId: 'u1' },
    });
    expect(result).toMatchObject({ restored: 0, skipped: 0, expired: 0, missing: 2 });
  });

  it('快照损坏时清理记录并跳过', async () => {
    db.taskDeletion.findMany.mockResolvedValue([record({ snapshot: 'not-json' })]);

    const result = await restoreDeletedTasks('u1', ['undo1'], NOW);

    expect(db.taskDeletion.delete).toHaveBeenCalledWith({ where: { id: 'undo1' } });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(result).toMatchObject({ restored: 0, skipped: 1 });
  });

  it('任务已存在（P2002）时视为已恢复并清理记录', async () => {
    db.taskDeletion.findMany.mockResolvedValue([record()]);
    tx.task.create.mockRejectedValue({ code: 'P2002' });

    const result = await restoreDeletedTasks('u1', ['undo1'], NOW);

    expect(db.taskDeletion.delete).toHaveBeenCalledWith({ where: { id: 'undo1' } });
    expect(result).toMatchObject({ restored: 0, skipped: 1 });
  });
});
