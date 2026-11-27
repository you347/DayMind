import { describe, expect, it } from 'vitest';
import type { TaskData } from '../../types';
import {
  ISLAND_STATES,
  countPending,
  escapeTarget,
  findNextTask,
  formatCountdown,
  isDueSoon,
  nextSlotTime,
  recentKeys,
  taskProgress,
  timeToMinutes,
  todayTasksOf,
  weekCompletion,
} from '../islandUtils';

function task(overrides: Partial<TaskData> = {}): TaskData {
  return {
    id: overrides.id ?? Math.random().toString(36).slice(2),
    date: '2026-11-27',
    time: '09:00',
    title: '任务',
    desc: '',
    color: 'blue',
    icon: 'Sparkles',
    completed: false,
    priority: 'medium',
    ...overrides,
  };
}

describe('islandUtils 时间与任务', () => {
  it('HH:mm 转分钟，非法值返回 NaN', () => {
    expect(timeToMinutes('09:30')).toBe(570);
    expect(timeToMinutes('23:59')).toBe(1439);
    expect(timeToMinutes('9:30')).toBe(570);
    expect(Number.isNaN(timeToMinutes('abc'))).toBe(true);
  });

  it('只保留当天任务并按时间升序', () => {
    const rows = todayTasksOf(
      [
        task({ id: 'b', time: '20:00' }),
        task({ id: 'a', time: '08:00' }),
        task({ id: 'x', date: '2026-11-26', time: '09:00' }),
      ],
      '2026-11-27',
    );
    expect(rows.map((row) => row.id)).toEqual(['a', 'b']);
  });

  it('下一项任务跳过已完成与已过时间', () => {
    const rows = [
      task({ id: 'done', time: '10:00', completed: true }),
      task({ id: 'past', time: '11:00' }),
      task({ id: 'next', time: '15:00' }),
      task({ id: 'later', time: '18:00' }),
    ];
    expect(findNextTask(rows, 12 * 60)?.id).toBe('next');
    expect(findNextTask(rows, 19 * 60)).toBeNull();
    expect(countPending(rows)).toBe(3);
  });

  it('完成率四舍五入，空列表为 0', () => {
    expect(taskProgress([]).percent).toBe(0);
    expect(
      taskProgress([task({ completed: true }), task({ completed: true }), task()]).percent,
    ).toBe(67);
  });

  it('倒计时文案覆盖现在/分钟/小时', () => {
    expect(formatCountdown(0)).toBe('现在');
    expect(formatCountdown(25)).toBe('25 分钟后');
    expect(formatCountdown(120)).toBe('2 小时后');
    expect(formatCountdown(95)).toBe('1 小时 35 分后');
  });
});

describe('islandUtils 状态与交互', () => {
  it('Esc 逐级回退而不是一步到 idle', () => {
    expect(escapeTarget('panel')).toBe('expanded');
    expect(escapeTarget('expanded')).toBe('hover');
    expect(escapeTarget('hover')).toBe('idle');
    expect(escapeTarget('idle')).toBe('idle');
  });

  it('四态尺寸符合规格表', () => {
    expect(ISLAND_STATES.idle).toMatchObject({ width: 260, height: 42 });
    expect(ISLAND_STATES.hover).toMatchObject({ width: 500, height: 60 });
    expect(ISLAND_STATES.expanded).toMatchObject({ width: 860, height: 150 });
    expect(ISLAND_STATES.panel).toMatchObject({ width: 860, height: 400 });
  });

  it('提醒高亮窗口为到点前 1 分钟至到点后 2 分钟', () => {
    const now = new Date('2026-11-27T15:00:00');
    expect(isDueSoon('2026-11-27T15:00', now)).toBe(true);
    expect(isDueSoon('2026-11-27T14:59', now)).toBe(true);
    expect(isDueSoon('2026-11-27T14:57', now)).toBe(false);
    expect(isDueSoon('2026-11-27T15:03', now)).toBe(false);
    expect(isDueSoon(null, now)).toBe(false);
    expect(isDueSoon('not-a-date', now)).toBe(false);
  });

  it('快速添加默认落到下一个半点', () => {
    expect(nextSlotTime(new Date('2026-11-27T15:01:00'))).toBe('15:30');
    expect(nextSlotTime(new Date('2026-11-27T15:26:00'))).toBe('16:00');
    expect(nextSlotTime(new Date('2026-11-27T23:50:00'))).toBe('23:55');
  });

  it('近 7 天完成度按天统计，空日期为 0', () => {
    const keys = ['2026-11-25', '2026-11-26', '2026-11-27'];
    const bars = weekCompletion(
      [
        task({ date: '2026-11-25', completed: true }),
        task({ date: '2026-11-25', completed: false }),
        task({ date: '2026-11-27', completed: true }),
      ],
      keys,
    );
    expect(bars.map((bar) => bar.percent)).toEqual([50, 0, 100]);
    expect(bars[0].label).toBe('三');
    expect(bars[2].done).toBe(1);
  });

  it('最近 7 天从旧到新并含今天', () => {
    expect(recentKeys('2026-11-27', 7)).toEqual([
      '2026-11-21',
      '2026-11-22',
      '2026-11-23',
      '2026-11-24',
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
    ]);
  });
});
