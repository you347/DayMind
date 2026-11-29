import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  task: { findMany: vi.fn() },
  focusSession: { findMany: vi.fn() },
  moodLog: { findMany: vi.fn() },
  habit: { findMany: vi.fn() },
}));

vi.mock('../db', () => ({ prisma: db }));

import { loadWeeklyDataSummary } from './weekly';

const TODAY = '2026-11-29';
const DAYS = [
  '2026-11-23',
  '2026-11-24',
  '2026-11-25',
  '2026-11-26',
  '2026-11-27',
  '2026-11-28',
  '2026-11-29',
];

beforeEach(() => {
  vi.clearAllMocks();
  db.task.findMany.mockResolvedValue([]);
  db.focusSession.findMany.mockResolvedValue([]);
  db.moodLog.findMany.mockResolvedValue([]);
  db.habit.findMany.mockResolvedValue([]);
});

describe('loadWeeklyDataSummary', () => {
  it('以请求日期为锚点统计近 7 天', async () => {
    await loadWeeklyDataSummary('u1', TODAY);

    expect(db.task.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u1', date: { in: DAYS } } }),
    );
    expect(db.habit.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          checks: { where: { date: { in: DAYS } }, select: { date: true } },
        }),
      }),
    );
  });

  it('汇总任务完成率、专注时长、心情与习惯打卡率', async () => {
    db.task.findMany.mockResolvedValue([
      { date: '2026-11-23', completed: true },
      { date: '2026-11-24', completed: true },
      { date: '2026-11-25', completed: true },
      { date: '2026-11-26', completed: false },
    ]);
    db.focusSession.findMany.mockResolvedValue([
      { startedAt: new Date('2026-11-24T10:00:00'), durationMs: 25 * 60_000 },
      { startedAt: new Date('2026-11-25T10:00:00'), durationMs: 50 * 60_000 },
    ]);
    db.moodLog.findMany.mockResolvedValue([
      { mood: 'happy', energy: 80 },
      { mood: 'happy', energy: 60 },
    ]);
    db.habit.findMany.mockResolvedValue([
      { name: '阅读', checks: [{ date: '2026-11-24' }, { date: '2026-11-25' }] },
      { name: '喝水', checks: [] },
    ]);

    const summary = await loadWeeklyDataSummary('u1', TODAY);

    expect(summary).toContain('统计区间：2026-11-23 至 2026-11-29（7 天）');
    expect(summary).toContain('任务：共 4 项，完成 3 项（75%）。每日：11-23 1/1、11-24 1/1');
    expect(summary).toContain('专注：共 75 分钟、2 次，日均 11 分钟；最长 11-25 50 分钟。');
    expect(summary).toContain('心情：记录 2 次，平均能量 70；最常见心情 happy（2 次）。');
    expect(summary).toContain('习惯打卡：阅读 2/7 天、喝水 0/7 天。');
  });

  it('没有数据时给出四类温和兜底文案', async () => {
    const summary = await loadWeeklyDataSummary('u1', TODAY);

    expect(summary).toContain('任务：这周没有安排任务。');
    expect(summary).toContain('专注：这周没有专注记录。');
    expect(summary).toContain('心情：这周没有记录。');
    expect(summary).toContain('习惯：还没有设置习惯。');
  });
});
