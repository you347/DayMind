import { describe, expect, it } from 'vitest';
import { TEMPLATES } from './templates';

/** 把 HH:mm 转成当天分钟数，便于判断区间是否重叠 */
function minutesOf(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

describe('TEMPLATES', () => {
  it('模板 id 唯一', () => {
    const ids = TEMPLATES.map((template) => template.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('每套模板至少 4 条任务和 2 个习惯', () => {
    for (const template of TEMPLATES) {
      expect(template.tasks.length, template.id).toBeGreaterThanOrEqual(4);
      expect(template.habits.length, template.id).toBeGreaterThanOrEqual(2);
    }
  });

  it('所有任务时间符合 HH:mm', () => {
    for (const template of TEMPLATES) {
      for (const task of template.tasks) {
        expect(task.time, `${template.id} / ${task.title}`).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
      }
    }
  });

  it('预计时长在 5 到 720 分钟之间', () => {
    for (const template of TEMPLATES) {
      for (const task of template.tasks) {
        if (task.estimatedMinutes === undefined) continue;
        expect(task.estimatedMinutes, `${template.id} / ${task.title}`).toBeGreaterThanOrEqual(5);
        expect(task.estimatedMinutes, `${template.id} / ${task.title}`).toBeLessThanOrEqual(720);
      }
    }
  });

  it('同一天内的任务时间不重叠', () => {
    for (const template of TEMPLATES) {
      const intervals = template.tasks.map((task) => {
        const start = minutesOf(task.time);
        return { title: task.title, start, end: start + (task.estimatedMinutes ?? 0) };
      });

      for (let i = 0; i < intervals.length; i += 1) {
        for (let j = i + 1; j < intervals.length; j += 1) {
          const a = intervals[i];
          const b = intervals[j];
          const overlap = a.start < b.end && b.start < a.end;
          expect(
            overlap,
            `${template.id}: 「${a.title}」与「${b.title}」时间重叠`,
          ).toBe(false);
        }
      }
    }
  });
});
