import { describe, expect, it } from 'vitest';
import { rescheduleDay, type ReschedulableTask } from './reschedule';

function task(
  overrides: Partial<ReschedulableTask> & Pick<ReschedulableTask, 'id' | 'time'>,
): ReschedulableTask {
  return { title: overrides.id, ...overrides };
}

describe('rescheduleDay 基础边界', () => {
  it('空列表返回空结果', () => {
    expect(rescheduleDay({ tasks: [], now: '10:00' })).toEqual({
      updates: [],
      overflow: [],
      reasons: [],
    });
  });

  it('全部完成时没有任何改动', () => {
    const result = rescheduleDay({
      tasks: [
        task({ id: 'a', time: '09:00', completed: true }),
        task({ id: 'b', time: '10:00', completed: true, estimatedMinutes: 60 }),
      ],
      now: '11:00',
    });
    expect(result.updates).toEqual([]);
    expect(result.overflow).toEqual([]);
    expect(result.reasons).toEqual([]);
  });

  it('全部固定时只说明固定任务保持不动', () => {
    const result = rescheduleDay({
      tasks: [
        task({ id: 'class', time: '09:00', fixed: true }),
        task({ id: 'meeting', time: '14:00', fixed: true }),
      ],
      now: '10:00',
    });
    expect(result.updates).toEqual([]);
    expect(result.overflow).toEqual([]);
    expect(result.reasons).toEqual(['有 2 条固定任务保持不动']);
  });

  it('任务刚好排到 dayEnd 不算溢出', () => {
    const result = rescheduleDay({
      tasks: [task({ id: 'a', time: '09:00', estimatedMinutes: 60 })],
      now: '09:00',
      dayStart: '09:00',
      dayEnd: '10:00',
      bufferMinutes: 0,
    });
    expect(result.updates).toEqual([{ id: 'a', time: '09:00' }]);
    expect(result.overflow).toEqual([]);
    expect(result.reasons).toEqual([]);
  });

  it('放不下的任务进 overflow，并保持未溢出任务的安排', () => {
    const result = rescheduleDay({
      tasks: [
        task({ id: 'a', time: '09:00', estimatedMinutes: 60 }),
        task({ id: 'b', time: '09:30', estimatedMinutes: 30 }),
      ],
      now: '09:00',
      dayStart: '09:00',
      dayEnd: '10:00',
      bufferMinutes: 0,
    });
    expect(result.updates).toEqual([{ id: 'a', time: '09:00' }]);
    expect(result.overflow).toEqual(['b']);
    expect(result.reasons).toEqual(['1 条任务超出 10:00，已移到明天']);
  });
});

describe('rescheduleDay 排序与能量软约束', () => {
  it('energy=80 保持重任务在前，energy=30 把重任务挪到末尾', () => {
    const tasks = [
      task({ id: 'report', time: '09:00', estimatedMinutes: 90, priority: 'high' }),
      task({ id: 'mail', time: '09:30', estimatedMinutes: 30, priority: 'low' }),
    ];
    const base = { tasks, now: '09:00', dayStart: '09:00' };

    const energetic = rescheduleDay({ ...base, energy: 80 });
    expect(energetic.updates).toEqual([
      { id: 'report', time: '09:00' },
      { id: 'mail', time: '10:35' },
    ]);

    const tired = rescheduleDay({ ...base, energy: 30 });
    expect(tired.updates).toEqual([
      { id: 'mail', time: '09:30' },
      { id: 'report', time: '10:05' },
    ]);
    expect(tired.reasons).toEqual(['今天能量偏低，把 1 条 1 小时以上的重任务排到了后面']);
  });

  it('能量低时只有 high 且 >= 60 分钟的任务被挪后', () => {
    const result = rescheduleDay({
      tasks: [
        task({ id: 'big', time: '09:00', estimatedMinutes: 90, priority: 'high' }),
        task({ id: 'small', time: '09:10', estimatedMinutes: 30, priority: 'high' }),
        task({ id: 'medium', time: '09:20', estimatedMinutes: 120, priority: 'medium' }),
      ],
      now: '09:00',
      dayStart: '09:00',
      energy: 10,
      bufferMinutes: 0,
    });
    // big 被挪到末尾，small/medium 按优先级与时间先排
    expect(result.updates.map((update) => update.id)).toEqual(['small', 'medium', 'big']);
  });

  it('按 high → medium → low 排序', () => {
    const result = rescheduleDay({
      tasks: [
        task({ id: 'low', time: '09:00', estimatedMinutes: 30, priority: 'low' }),
        task({ id: 'mid', time: '09:00', estimatedMinutes: 30, priority: 'medium' }),
        task({ id: 'high', time: '09:00', estimatedMinutes: 30, priority: 'high' }),
      ],
      now: '09:00',
      dayStart: '09:00',
      bufferMinutes: 0,
    });
    expect(result.updates).toEqual([
      { id: 'high', time: '09:00' },
      { id: 'mid', time: '09:30' },
      { id: 'low', time: '10:00' },
    ]);
  });

  it('同优先级同时间用 id 做稳定兜底', () => {
    const result = rescheduleDay({
      tasks: [
        task({ id: 'b', time: '09:00', estimatedMinutes: 60, priority: 'high' }),
        task({ id: 'a', time: '09:00', estimatedMinutes: 30, priority: 'high' }),
      ],
      now: '09:00',
      dayStart: '09:00',
      bufferMinutes: 0,
    });
    expect(result.updates).toEqual([
      { id: 'a', time: '09:00' },
      { id: 'b', time: '09:30' },
    ]);
  });
});

describe('rescheduleDay 时间与时长处理', () => {
  it('estimatedMinutes 缺失时按 30 分钟占位', () => {
    const result = rescheduleDay({
      tasks: [
        task({ id: 'a', time: '08:00' }),
        task({ id: 'b', time: '08:20', estimatedMinutes: 10 }),
      ],
      now: '08:00',
      dayStart: '08:00',
    });
    // 08:00 + 30 分钟默认时长 + 5 分钟 buffer = 08:35，b 被顺延
    expect(result.updates).toEqual([
      { id: 'a', time: '08:00' },
      { id: 'b', time: '08:35' },
    ]);
  });

  it('两条任务之间留出 buffer', () => {
    const tasks = [
      task({ id: 'a', time: '09:00', estimatedMinutes: 30 }),
      task({ id: 'b', time: '09:00', estimatedMinutes: 30 }),
    ];
    const withBuffer = rescheduleDay({ tasks, now: '09:00', dayStart: '09:00' });
    expect(withBuffer.updates).toEqual([
      { id: 'a', time: '09:00' },
      { id: 'b', time: '09:35' },
    ]);

    const noBuffer = rescheduleDay({ tasks, now: '09:00', dayStart: '09:00', bufferMinutes: 0 });
    expect(noBuffer.updates).toEqual([
      { id: 'a', time: '09:00' },
      { id: 'b', time: '09:30' },
    ]);
  });

  it('时长钳制在 5–720 分钟', () => {
    const short = rescheduleDay({
      tasks: [
        task({ id: 'tiny', time: '09:00', estimatedMinutes: 1 }),
        task({ id: 'next', time: '09:03', estimatedMinutes: 5 }),
      ],
      now: '09:00',
      dayStart: '09:00',
      bufferMinutes: 0,
    });
    expect(short.updates).toEqual([
      { id: 'tiny', time: '09:00' },
      { id: 'next', time: '09:05' },
    ]);

    const long = rescheduleDay({
      tasks: [
        task({ id: 'huge', time: '09:00', estimatedMinutes: 9999 }),
        task({ id: 'after', time: '10:00', estimatedMinutes: 30 }),
      ],
      now: '09:00',
      dayStart: '09:00',
      bufferMinutes: 0,
    });
    expect(long.updates).toEqual([
      { id: 'huge', time: '09:00' },
      { id: 'after', time: '21:00' },
    ]);
  });

  it('不把下午的任务硬提到上午', () => {
    const result = rescheduleDay({
      tasks: [task({ id: 'pm', time: '14:00', estimatedMinutes: 60 })],
      now: '08:00',
    });
    expect(result.updates).toEqual([{ id: 'pm', time: '14:00' }]);
    expect(result.reasons).toEqual([]);
  });

  it('早于 dayStart 的任务从 dayStart 开始排', () => {
    const result = rescheduleDay({
      tasks: [task({ id: 'early', time: '07:30', estimatedMinutes: 30 })],
      now: '06:00',
      dayStart: '09:00',
    });
    expect(result.updates).toEqual([{ id: 'early', time: '09:00' }]);
    expect(result.reasons).toEqual([]);
  });

  it('now 晚于任务原时间时从 now 开始，并说明最早开始时间', () => {
    const result = rescheduleDay({
      tasks: [task({ id: 'morning', time: '09:00', estimatedMinutes: 60 })],
      now: '14:30',
    });
    expect(result.updates).toEqual([{ id: 'morning', time: '14:30' }]);
    expect(result.reasons).toEqual(['最早从 14:30 开始安排']);
  });

  it('now 晚于 dayEnd 时全部溢出', () => {
    const result = rescheduleDay({
      tasks: [
        task({ id: 'a', time: '09:00', estimatedMinutes: 30 }),
        task({ id: 'b', time: '10:00', estimatedMinutes: 30 }),
      ],
      now: '23:30',
    });
    expect(result.updates).toEqual([]);
    expect(result.overflow).toEqual(['a', 'b']);
    expect(result.reasons).toEqual(['现在已过 23:00，2 条任务已移到明天']);
  });

  it('now 格式不合法时退回 dayStart 并说明', () => {
    const result = rescheduleDay({
      tasks: [task({ id: 'a', time: '09:00', estimatedMinutes: 30 })],
      now: '下午三点',
      dayStart: '09:00',
    });
    expect(result.updates).toEqual([{ id: 'a', time: '09:00' }]);
    expect(result.reasons).toEqual(['当前时间格式不合法，按 09:00 开始安排']);
  });
});

describe('rescheduleDay 非法输入', () => {
  it('时间格式不合法的任务被跳过并汇总成一条原因', () => {
    const result = rescheduleDay({
      tasks: [
        task({ id: 'bad-hour', time: '25:00' }),
        task({ id: 'bad-pad', time: '9:30' }),
        task({ id: 'ok', time: '10:00', estimatedMinutes: 30 }),
        task({ id: 'still-ok', time: '11:00', fixed: true }),
      ],
      now: '09:00',
      dayStart: '09:00',
    });
    expect(result.updates).toEqual([{ id: 'ok', time: '10:00' }]);
    expect(result.overflow).toEqual([]);
    expect(result.reasons).toEqual(['有 2 条任务时间格式不合法，已跳过', '有 1 条固定任务保持不动']);
  });

  it('dayStart 晚于 dayEnd 时不抛错，全部溢出并说明配置异常', () => {
    const result = rescheduleDay({
      tasks: [
        task({ id: 'a', time: '09:00', estimatedMinutes: 30 }),
        task({ id: 'b', time: '10:00', estimatedMinutes: 30 }),
      ],
      now: '08:00',
      dayStart: '23:00',
      dayEnd: '08:00',
    });
    expect(result.updates).toEqual([]);
    expect(result.overflow).toEqual(['a', 'b']);
    expect(result.reasons).toEqual(['日程起止时间配置异常（23:00 > 08:00），本次未做调整']);
  });

  it('reasons 最多 4 条', () => {
    const result = rescheduleDay({
      tasks: [
        task({ id: 'fixed', time: '08:00', fixed: true }),
        task({ id: 'bad', time: '99:99' }),
        task({ id: 'report', time: '09:00', estimatedMinutes: 90, priority: 'high' }),
        task({ id: 'mail', time: '09:30', estimatedMinutes: 30, priority: 'low' }),
      ],
      now: 'invalid',
      dayStart: '09:00',
      dayEnd: '10:00',
      energy: 30,
    });
    expect(result.reasons).toHaveLength(4);
    expect(result.reasons[0]).toBe('当前时间格式不合法，按 09:00 开始安排');
    expect(result.overflow).toEqual(['report']);
  });
});
