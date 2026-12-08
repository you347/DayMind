import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiOp } from '../schemas';
import type { ContextTaskRef } from './context';

const db = vi.hoisted(() => ({
  task: {
    findFirst: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
    createMany: vi.fn(),
  },
  taskDeletion: { create: vi.fn(), deleteMany: vi.fn() },
  habit: { findMany: vi.fn() },
  habitCheck: { findUnique: vi.fn(), create: vi.fn(), delete: vi.fn() },
  preference: { upsert: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('../db', () => ({
  prisma: db,
  TASK_WITH_SUBTASKS_INCLUDE: { subtasks: true },
}));

import { applyOps, inferPreferenceOps } from './ops';

const TODAY = '2026-11-29';
const NOW = '10:00';

function refs(): Map<string, ContextTaskRef> {
  return new Map([
    [
      '1',
      { id: 't1', date: TODAY, time: '09:00', title: '写周报', completed: false },
    ],
  ]);
}

function run(ops: AiOp[]) {
  return applyOps('u1', ops, refs(), TODAY, NOW);
}

beforeEach(() => {
  vi.clearAllMocks();
  db.task.findFirst.mockResolvedValue(null);
  db.task.updateMany.mockResolvedValue({ count: 1 });
  db.task.delete.mockResolvedValue({});
  db.task.deleteMany.mockResolvedValue({ count: 1 });
  db.task.createMany.mockResolvedValue({ count: 1 });
  db.taskDeletion.create.mockResolvedValue({ id: 'undo1' });
  db.taskDeletion.deleteMany.mockResolvedValue({ count: 0 });
  db.habit.findMany.mockResolvedValue([]);
  db.habitCheck.findUnique.mockResolvedValue(null);
  db.preference.upsert.mockResolvedValue({});
  db.$transaction.mockImplementation(async (operations: unknown[]) => Promise.all(operations));
});

describe('applyOps 任务操作', () => {
  it('完成任务时按 userId 归属更新，并记录执行说明', async () => {
    const result = await run([{ type: 'complete_task', target: '1' }]);

    expect(db.task.updateMany).toHaveBeenCalledWith({
      where: { id: 't1', userId: 'u1' },
      data: { completed: true },
    });
    expect(result).toEqual({ ok: 1, failed: 0, notes: ['完成任务「写周报」'] });
  });

  it('重新打开任务写入 completed=false', async () => {
    await run([{ type: 'uncomplete_task', target: '1' }]);

    expect(db.task.updateMany).toHaveBeenCalledWith({
      where: { id: 't1', userId: 'u1' },
      data: { completed: false },
    });
  });

  it('引用不存在的短 ID 时不访问数据库，返回失败说明', async () => {
    const result = await run([{ type: 'complete_task', target: '9' }]);

    expect(db.task.updateMany).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: 0, failed: 1, notes: ['找不到编号 #9（未执行）'] });
  });

  it('归属校验失败（count=0）按找不到任务处理', async () => {
    db.task.updateMany.mockResolvedValue({ count: 0 });

    const result = await run([{ type: 'complete_task', target: '1' }]);

    expect(result).toEqual({ ok: 0, failed: 1, notes: ['找不到任务「写周报」（未执行）'] });
  });

  it('更新任务只传模型给出的字段', async () => {
    // reminderAt 在 schema 里经 transform，输出类型上是必填键（值可为 undefined），
    // 与 aiOutputSchema.parse 的产物保持一致
    await run([
      { type: 'update_task', target: '1', time: '15:30', title: '写周报终稿', reminderAt: undefined },
    ]);

    expect(db.task.updateMany).toHaveBeenCalledWith({
      where: { id: 't1', userId: 'u1' },
      data: { time: '15:30', title: '写周报终稿' },
    });
  });

  it('更新任务没有给出任何字段时直接失败', async () => {
    const result = await run([{ type: 'update_task', target: '1', reminderAt: undefined }]);

    expect(db.task.updateMany).not.toHaveBeenCalled();
    expect(result).toEqual({
      ok: 0,
      failed: 1,
      notes: ['#1 没有给出要修改的内容（未执行）'],
    });
  });

  it('删除任务前写入撤销快照，并返回 token', async () => {
    db.task.findFirst.mockResolvedValue({
      id: 't1',
      userId: 'u1',
      date: TODAY,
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
      updatedAt: new Date('2026-11-29T01:00:00.000Z'),
      subtasks: [{ id: 's1', title: '列提纲', completed: true, position: 0 }],
    });

    const result = await run([{ type: 'delete_task', target: '1' }]);

    expect(db.task.findFirst).toHaveBeenCalledWith({
      where: { id: 't1', userId: 'u1' },
      include: expect.anything(),
    });
    const createArg = db.taskDeletion.create.mock.calls[0][0] as {
      data: { snapshot: string; taskId: string; title: string };
    };
    expect(createArg.data).toMatchObject({ taskId: 't1', title: '写周报' });
    const snapshot = JSON.parse(createArg.data.snapshot) as {
      subtasks: { id: string }[];
      createdAt: string;
    };
    expect(snapshot.subtasks).toEqual([
      { id: 's1', title: '列提纲', completed: true, position: 0 },
    ]);
    expect(snapshot.createdAt).toBe('2026-11-29T01:00:00.000Z');
    expect(db.task.delete).toHaveBeenCalledWith({ where: { id: 't1', userId: 'u1' } });
    expect(result).toEqual({
      ok: 1,
      failed: 0,
      notes: ['删除任务「写周报」'],
      deletedTasks: [{ token: 'undo1', title: '写周报' }],
    });
  });

  it('任务不存在时不写快照也不删除', async () => {
    const result = await run([{ type: 'delete_task', target: '1' }]);

    expect(db.taskDeletion.create).not.toHaveBeenCalled();
    expect(db.task.delete).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: 0, failed: 1, notes: ['找不到任务「写周报」（未执行）'] });
  });
});

describe('applyOps 习惯打卡', () => {
  beforeEach(() => {
    db.habit.findMany.mockResolvedValue([{ id: 'h1', name: '阅读' }]);
  });

  it('未指定 checked 时按当天状态切换为打卡', async () => {
    const result = await run([{ type: 'toggle_habit_check', habit: '阅读' }]);

    expect(db.habitCheck.create).toHaveBeenCalledWith({
      data: { habitId: 'h1', date: TODAY },
    });
    expect(result).toEqual({ ok: 1, failed: 0, notes: ['打卡「阅读」'] });
  });

  it('已打卡且显式 checked=false 时删除打卡记录', async () => {
    db.habitCheck.findUnique.mockResolvedValue({ id: 'c1' });

    const result = await run([{ type: 'toggle_habit_check', habit: '阅读', checked: false }]);

    expect(db.habitCheck.delete).toHaveBeenCalledWith({
      where: { habitId_date: { habitId: 'h1', date: TODAY } },
    });
    expect(result).toEqual({ ok: 1, failed: 0, notes: ['取消打卡「阅读」'] });
  });

  it('习惯名忽略大小写与首尾空格匹配，找不到时失败', async () => {
    const matched = await run([{ type: 'toggle_habit_check', habit: '  阅读 ' }]);
    expect(matched.ok).toBe(1);

    db.habit.findMany.mockResolvedValue([{ id: 'h1', name: '阅读' }]);
    const missing = await run([{ type: 'toggle_habit_check', habit: '冥想' }]);
    expect(missing).toEqual({ ok: 0, failed: 1, notes: ['找不到习惯「冥想」（未执行）'] });
  });
});

describe('applyOps 重复任务与偏好', () => {
  it('今天对应时间已过时从明天开始展开', async () => {
    const result = await run([
      {
        type: 'create_recurring_task',
        title: '跑步',
        time: '07:00',
        repeatRule: 'daily',
        desc: '',
        estimatedMinutes: undefined,
      },
    ]);

    const data = db.task.createMany.mock.calls[0][0].data as { date: string; repeatRule: string }[];
    expect(data).toHaveLength(30);
    expect(data[0].date).toBe('2026-11-30');
    expect(data.every((row) => row.repeatRule === 'daily')).toBe(true);
    expect(result).toEqual({
      ok: 1,
      failed: 0,
      notes: ['创建重复任务「跑步」（每天，共 30 天）'],
    });
  });

  it('今天的安排还没到时间时从今天开始', async () => {
    await run([
      {
        type: 'create_recurring_task',
        title: '跑步',
        time: '19:00',
        repeatRule: 'weekly',
        desc: '',
        estimatedMinutes: undefined,
      },
    ]);

    const data = db.task.createMany.mock.calls[0][0].data as { date: string }[];
    expect(data[0].date).toBe(TODAY);
  });

  it('更新偏好时走 upsert，未给字段则失败', async () => {
    const result = await run([{ type: 'update_preferences', tone: 80 }]);

    expect(db.preference.upsert).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      update: { tone: 80 },
      create: { userId: 'u1', tone: 80 },
    });
    expect(result).toEqual({ ok: 1, failed: 0, notes: ['更新了偏好设置'] });

    const empty = await run([{ type: 'update_preferences' }]);
    expect(empty).toEqual({ ok: 0, failed: 1, notes: ['没有给出要修改的偏好（未执行）'] });
  });

  it('单条指令抛错只记失败，不影响其它指令', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    db.habit.findMany.mockRejectedValue(new Error('db down'));

    const result = await run([
      { type: 'toggle_habit_check', habit: '阅读' },
      { type: 'complete_task', target: '1' },
    ]);

    expect(result.ok).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.notes).toEqual(['toggle_habit_check 执行失败（未执行）', '完成任务「写周报」']);
    errorSpy.mockRestore();
  });
});

describe('inferPreferenceOps', () => {
  it('识别简洁/温柔的语调偏好', () => {
    expect(inferPreferenceOps('你以后说话简洁点')).toEqual([
      { type: 'update_preferences', tone: 80 },
    ]);
    expect(inferPreferenceOps('语气温柔一点')).toEqual([
      { type: 'update_preferences', tone: 20 },
    ]);
  });

  it('识别详细/简短的详略偏好', () => {
    expect(inferPreferenceOps('以后详细一点')).toEqual([
      { type: 'update_preferences', detailed: true },
    ]);
    expect(inferPreferenceOps('以后少写一点')).toEqual([
      { type: 'update_preferences', detailed: false },
    ]);
  });

  it('普通闲聊不产出 ops', () => {
    expect(inferPreferenceOps('今天天气不错')).toEqual([]);
  });
});
