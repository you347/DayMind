import { describe, expect, it } from 'vitest';
import type { TaskData } from '../app/types';
import { pickFocusTarget } from './focusTarget';

function makeTask(id: string, date: string, time: string, completed = false): TaskData {
  return {
    id,
    createdAt: '2026-12-14T00:00:00.000Z',
    date,
    time,
    title: id,
    desc: '',
    color: 'blue',
    icon: 'Sparkles',
    completed,
    priority: 'medium',
  };
}

describe('pickFocusTarget', () => {
  const today = '2026-12-15';

  it('返回今天及以后未完成任务里日期与时间最靠前的一条', () => {
    const tasks = [
      makeTask('明天上午', '2026-12-16', '09:00'),
      makeTask('今天下午', '2026-12-15', '14:00'),
      makeTask('今天上午', '2026-12-15', '09:30'),
    ];

    expect(pickFocusTarget(tasks, today)?.id).toBe('今天上午');
  });

  it('跳过已完成与已过期的任务', () => {
    const tasks = [
      makeTask('昨天遗留', '2026-12-14', '08:00'),
      makeTask('已完成', '2026-12-15', '08:00', true),
      makeTask('明天', '2026-12-16', '10:00'),
    ];

    expect(pickFocusTarget(tasks, today)?.id).toBe('明天');
  });

  it('今天已经排到晚些时候，仍优先于明天更早的任务', () => {
    const tasks = [makeTask('明天清晨', '2026-12-16', '06:00'), makeTask('今晚', '2026-12-15', '22:00')];

    expect(pickFocusTarget(tasks, today)?.id).toBe('今晚');
  });

  it('没有可专注的任务时返回 null', () => {
    expect(pickFocusTarget([], today)).toBeNull();
    expect(pickFocusTarget([makeTask('昨天', '2026-12-14', '09:00')], today)).toBeNull();
  });

  it('不修改传入的任务数组', () => {
    const tasks = [makeTask('b', '2026-12-16', '09:00'), makeTask('a', '2026-12-15', '09:00')];
    const copy = [...tasks];

    pickFocusTarget(tasks, today);

    expect(tasks).toEqual(copy);
  });
});
