import { describe, expect, it } from 'vitest';
import { detectConflicts, type ConflictCandidate } from './conflicts';

function task(id: string, time: string, estimatedMinutes?: number): ConflictCandidate {
  return { id, title: `任务 ${id}`, time, estimatedMinutes };
}

describe('detectConflicts', () => {
  it('空列表返回空结果', () => {
    expect(detectConflicts([])).toEqual([]);
  });

  it('单条任务不会与自己冲突', () => {
    expect(detectConflicts([task('a', '10:00', 60)])).toEqual([]);
  });

  it('端点相接不算冲突', () => {
    // 10:00-11:00 与 11:00-11:30，前者结束正好等于后者开始
    expect(detectConflicts([task('a', '10:00', 60), task('b', '11:00', 30)])).toEqual([]);
  });

  it('部分重叠：算出重叠分钟数与重叠起点', () => {
    const result = detectConflicts([task('a', '10:00', 60), task('b', '10:30', 60)]);
    expect(result).toEqual([{ a: 'a', b: 'b', overlapMinutes: 30, at: '10:30' }]);
  });

  it('完全包含也算冲突，且与输入顺序无关', () => {
    const forward = detectConflicts([task('a', '10:00', 120), task('b', '10:30', 30)]);
    const backward = detectConflicts([task('b', '10:30', 30), task('a', '10:00', 120)]);
    const expected = [{ a: 'a', b: 'b', overlapMinutes: 30, at: '10:30' }];
    expect(forward).toEqual(expected);
    expect(backward).toEqual(expected);
  });

  it('三条任务叠在一起产出 3 对，并按 at / id 稳定排序', () => {
    const result = detectConflicts([
      task('a', '10:00', 60), // 10:00-11:00
      task('b', '10:20', 60), // 10:20-11:20
      task('c', '10:40', 60), // 10:40-11:40
    ]);
    expect(result).toEqual([
      { a: 'a', b: 'b', overlapMinutes: 40, at: '10:20' },
      { a: 'a', b: 'c', overlapMinutes: 20, at: '10:40' },
      { a: 'b', b: 'c', overlapMinutes: 40, at: '10:40' },
    ]);
  });

  it('缺少 estimatedMinutes 时按 30 分钟计算', () => {
    // 默认时长下 09:00-09:30 与 09:20-09:50 重叠 10 分钟
    const result = detectConflicts([task('a', '09:00'), task('b', '09:20')]);
    expect(result).toEqual([{ a: 'a', b: 'b', overlapMinutes: 10, at: '09:20' }]);
  });

  it('非法 time 的任务直接跳过，不影响其余任务', () => {
    const result = detectConflicts([
      task('bad1', '9:30', 60), // 缺前导零
      task('bad2', '25:00', 60), // 小时越界
      task('bad3', '10:60', 60), // 分钟越界
      task('bad4', 'abc', 60),
      task('bad5', '', 60),
      task('a', '10:00', 60),
      task('b', '10:30', 60),
    ]);
    expect(result).toEqual([{ a: 'a', b: 'b', overlapMinutes: 30, at: '10:30' }]);
  });

  it('结果按 at 升序、再按 a/b 的 id 升序，不随输入顺序变化', () => {
    const result = detectConflicts([
      task('e', '14:30', 60), // 14:30-15:30
      task('c', '10:30', 30), // 10:30-11:00
      task('a', '10:00', 60), // 10:00-11:00
      task('d', '14:00', 60), // 14:00-15:00
      task('b', '10:30', 60), // 10:30-11:30
    ]);
    expect(result).toEqual([
      { a: 'a', b: 'b', overlapMinutes: 30, at: '10:30' },
      { a: 'a', b: 'c', overlapMinutes: 30, at: '10:30' },
      { a: 'b', b: 'c', overlapMinutes: 30, at: '10:30' },
      { a: 'd', b: 'e', overlapMinutes: 30, at: '14:30' },
    ]);
  });

  it('时长下限 5 分钟、上限 720 分钟', () => {
    // 1 分钟被夹到 5 分钟：10:00-10:05 与 10:04 起重叠 1 分钟
    expect(detectConflicts([task('a', '10:00', 1), task('b', '10:04', 30)])).toEqual([
      { a: 'a', b: 'b', overlapMinutes: 1, at: '10:04' },
    ]);

    // 9999 分钟被夹到 720 分钟：08:00 + 12h = 20:00，仍覆盖 19:00
    expect(detectConflicts([task('a', '08:00', 9999), task('b', '19:00', 30)])).toEqual([
      { a: 'a', b: 'b', overlapMinutes: 30, at: '19:00' },
    ]);
  });

  it('不修改入参数组', () => {
    const input = [task('b', '10:30', 60), task('a', '10:00', 60)];
    const snapshot = [...input];
    detectConflicts(input);
    expect(input).toEqual(snapshot);
  });
});
