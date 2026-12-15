import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { NotificationData, TaskData } from '../../types';
import {
  ISLAND_LADDER,
  ISLAND_STATES,
  activityFor,
  countPending,
  escapeTarget,
  findNextTask,
  formatClock,
  formatDateLabel,
  formatCountdown,
  formatTemperature,
  greetingForHour,
  isDueSoon,
  msToNextMinute,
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
    expect(ISLAND_STATES.idle).toMatchObject({ width: 420, height: 48 });
    expect(ISLAND_STATES.hover).toMatchObject({ width: 620, height: 84 });
    expect(ISLAND_STATES.expanded).toMatchObject({ width: 880, height: 184 });
    expect(ISLAND_STATES.panel).toMatchObject({ width: 940, height: 440 });
  });

  it('状态阶梯由小到大，桌面窗口按它判断「先放大」还是「后缩小」', () => {
    expect([...ISLAND_LADDER]).toEqual(['idle', 'hover', 'expanded', 'panel']);
    for (let index = 1; index < ISLAND_LADDER.length; index += 1) {
      const lower = ISLAND_STATES[ISLAND_LADDER[index - 1]];
      const higher = ISLAND_STATES[ISLAND_LADDER[index]];
      expect(higher.width, `${ISLAND_LADDER[index - 1]} → ${ISLAND_LADDER[index]}`).toBeGreaterThanOrEqual(lower.width);
      expect(higher.height, `${ISLAND_LADDER[index - 1]} → ${ISLAND_LADDER[index]}`).toBeGreaterThan(lower.height);
    }
  });

  it('桌面壳的窗口尺寸表与本表一致（两处各写了一份，改动时容易漏改）', () => {
    const source = readFileSync(new URL('../../../desktop/main.js', import.meta.url), 'utf8');
    const table = /const STATE_TABLE = \{([\s\S]*?)\};/.exec(source)?.[1] ?? '';

    for (const state of ['idle', 'hover', 'expanded', 'panel'] as const) {
      const row = new RegExp(`${state}: \\{ width: (\\d+), height: (\\d+)`).exec(table);
      expect(row, state).not.toBeNull();
      expect({ width: Number(row?.[1]), height: Number(row?.[2]) }).toEqual({
        width: ISLAND_STATES[state].width,
        height: ISLAND_STATES[state].height,
      });
    }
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

describe('islandUtils 此刻的事项', () => {
  const notice: NotificationData = {
    id: 'n1',
    title: '任务回顾',
    body: '',
    level: 'info',
    createdAt: '2026-12-15T02:00:00.000Z',
    expiresAt: null,
  };
  const next = task({ id: 'next', time: '14:30', title: '写周报' });
  const base = {
    notification: null,
    focus: null,
    dueTask: null,
    nextTask: null,
    countdown: '',
    pending: 0,
    progress: { done: 0, total: 0, percent: 0 },
  };

  it('未读提醒优先于其它一切', () => {
    expect(
      activityFor({ ...base, notification: notice, nextTask: next, countdown: '36 分钟后', pending: 2 }),
    ).toEqual({ kind: 'notification', title: '任务回顾', meta: 'DayMind 提醒', tone: 'alert', taskId: null });
  });

  it('专注进行中显示剩余时间，并带上正在专注的任务', () => {
    expect(
      activityFor({
        ...base,
        focus: { taskId: 'f1', title: '写周报', clock: '24:58' },
        nextTask: next,
        countdown: '36 分钟后',
      }),
    ).toEqual({ kind: 'focus', title: '写周报', meta: '24:58', tone: 'focus', taskId: 'f1' });
  });

  it('到点的任务用黄色提醒，其次才是下一项任务', () => {
    const due = task({ id: 'due', time: '10:24', title: '站会' });
    expect(activityFor({ ...base, dueTask: due, nextTask: next, countdown: '36 分钟后' })).toEqual({
      kind: 'due',
      title: '站会',
      meta: '到点了',
      tone: 'alert',
      taskId: 'due',
    });
    expect(activityFor({ ...base, nextTask: next, countdown: '4 小时 6 分后', pending: 3 })).toEqual({
      kind: 'next',
      title: '写周报',
      meta: '4 小时 6 分后',
      tone: null,
      taskId: 'next',
    });
  });

  it('没有待开始的任务时显示待完成数量；全部完成是绿色的；没有任务是空状态', () => {
    expect(
      activityFor({
        ...base,
        pending: 2,
        progress: { done: 1, total: 3, percent: 33 },
      }),
    ).toEqual({
      kind: 'pending',
      title: '还有 2 项待完成',
      meta: '1/3 已完成',
      tone: null,
      taskId: null,
    });
    expect(activityFor({ ...base, progress: { done: 2, total: 2, percent: 100 } })).toEqual({
      kind: 'done',
      title: '今天全部完成',
      meta: '2 项任务',
      tone: 'done',
      taskId: null,
    });
    expect(activityFor(base)).toEqual({
      kind: 'empty',
      title: '今天还没有安排',
      meta: '点击添加',
      tone: null,
      taskId: null,
    });
  });
});

describe('islandUtils 时钟与日期', () => {
  it('格式化 24 小时制时钟，可选带秒', () => {
    expect(formatClock(new Date(2026, 11, 15, 9, 5, 7))).toBe('09:05');
    expect(formatClock(new Date(2026, 11, 15, 23, 59, 7), true)).toBe('23:59:07');
  });

  it('下一次整分的等待时间总是正数，且留出 40ms 余量', () => {
    expect(msToNextMinute(new Date(2026, 11, 15, 10, 24, 0, 0))).toBe(60_040);
    expect(msToNextMinute(new Date(2026, 11, 15, 10, 24, 59, 960))).toBe(80);
  });

  it('日期标签手工拼接，不依赖运行环境的格式化', () => {
    expect(formatDateLabel(new Date(2026, 11, 15))).toBe('12月15日 周二');
    expect(formatDateLabel(new Date(2026, 0, 1))).toBe('1月1日 周四');
  });

  it('气温四舍五入并带度数符号', () => {
    expect(formatTemperature(-8.4)).toBe('-8°');
    expect(formatTemperature(12.6)).toBe('13°');
    expect(formatTemperature(0.2)).toBe('0°');
  });

  it('按时刻划分问候语', () => {
    expect(greetingForHour(4)).toBe('夜深了');
    expect(greetingForHour(8)).toBe('早上好');
    expect(greetingForHour(11)).toBe('上午好');
    expect(greetingForHour(13)).toBe('中午好');
    expect(greetingForHour(17)).toBe('下午好');
    expect(greetingForHour(20)).toBe('晚上好');
    expect(greetingForHour(23)).toBe('夜深了');
  });
});
