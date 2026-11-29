import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  task: { findMany: vi.fn() },
  habit: { findMany: vi.fn() },
}));

vi.mock('../db', () => ({ prisma: db }));

import { loadUserContext, shiftDateKey } from './context';

beforeEach(() => {
  vi.clearAllMocks();
  db.task.findMany.mockResolvedValue([]);
  db.habit.findMany.mockResolvedValue([]);
});

describe('shiftDateKey', () => {
  it('按本地日期平移并正确处理月末', () => {
    expect(shiftDateKey('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDateKey('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('loadUserContext', () => {
  it('查询今天、明天、后天与 planDate 的去重日期，并按日期时间排序取数', async () => {
    await loadUserContext('u1', '2026-11-29', '2026-12-05');

    expect(db.task.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'u1',
          date: { in: ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-05'] },
        },
        orderBy: [{ date: 'asc' }, { time: 'asc' }],
      }),
    );
    expect(db.habit.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u1' },
        select: expect.objectContaining({
          checks: { where: { date: '2026-11-29' }, select: { id: true } },
        }),
      }),
    );
  });

  it('按日期分组输出短 ID，并带出完成状态与习惯打卡状态', async () => {
    db.task.findMany.mockResolvedValue([
      { id: 't1', date: '2026-11-29', time: '09:00', title: '早餐', completed: true },
      { id: 't2', date: '2026-11-29', time: '10:00', title: '写周报', completed: false },
      { id: 't3', date: '2026-11-30', time: '08:00', title: '跑步', completed: false },
    ]);
    db.habit.findMany.mockResolvedValue([
      { name: '阅读', checks: [{ id: 'c1' }] },
      { name: '喝水', checks: [] },
    ]);

    const { block, taskRefs } = await loadUserContext('u1', '2026-11-29', '2026-11-29');

    expect(block).toContain('— 今天（2026-11-29）');
    expect(block).toContain('— 明天（2026-11-30）');
    expect(block).toContain('#1 09:00 早餐（已完成）');
    expect(block).toContain('#2 10:00 写周报');
    expect(block).toContain('#3 08:00 跑步');
    expect(block).toContain('阅读 ✓已打卡');
    expect(block).toContain('喝水 ○未打卡');
    expect(taskRefs.size).toBe(3);
    expect(taskRefs.get('2')).toEqual({
      id: 't2',
      date: '2026-11-29',
      time: '10:00',
      title: '写周报',
      completed: false,
    });
  });

  it('没有任务与习惯时给出空态文案', async () => {
    const { block, taskRefs } = await loadUserContext('u1', '2026-11-29', '2026-11-29');

    expect(block).toContain('近三天还没有任何任务安排。');
    expect(block).toContain('还没有设置任何习惯。');
    expect(taskRefs.size).toBe(0);
  });

  it('planDate 落在后天之后时补充对应日期标题', async () => {
    db.task.findMany.mockResolvedValue([
      { id: 't1', date: '2026-12-05', time: '15:00', title: '评审', completed: false },
    ]);

    const { block } = await loadUserContext('u1', '2026-11-29', '2026-12-05');

    expect(block).toContain('— 12月5日 周六（2026-12-05）');
  });
});
