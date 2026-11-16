import { describe, expect, it } from 'vitest';
import {
  chatRequestSchema,
  habitToggleSchema,
  preferenceUpdateSchema,
  taskDraftSchema,
  taskUpdateSchema,
} from './schemas';

describe('taskDraftSchema', () => {
  it('接受合法任务并去除标题首尾空格', () => {
    const result = taskDraftSchema.parse({
      title: '  写周报  ',
      date: '2026-10-24',
      time: '09:30',
    });
    expect(result.title).toBe('写周报');
    expect(result.priority).toBe('medium');
    expect(result.desc).toBe('');
  });

  it('拒绝空标题与非法日期', () => {
    expect(taskDraftSchema.safeParse({ title: '   ', date: '2026-10-24', time: '09:30' }).success).toBe(
      false,
    );
    expect(taskDraftSchema.safeParse({ title: '任务', date: '2026/10/24', time: '09:30' }).success).toBe(
      false,
    );
    expect(taskDraftSchema.safeParse({ title: '任务', date: '2026-10-24', time: '9:30' }).success).toBe(
      false,
    );
  });

  it('reminderAt 支持 datetime-local 格式与 null', () => {
    const base = { title: '任务', date: '2026-10-24', time: '09:30' };
    expect(taskDraftSchema.safeParse({ ...base, reminderAt: '2026-10-24T09:00' }).success).toBe(true);
    expect(taskDraftSchema.safeParse({ ...base, reminderAt: '2026-10-24T09:00:00' }).success).toBe(
      true,
    );
    expect(taskDraftSchema.safeParse({ ...base, reminderAt: null }).success).toBe(true);
    expect(taskDraftSchema.safeParse({ ...base, reminderAt: '09:00' }).success).toBe(false);
  });
});

describe('taskUpdateSchema', () => {
  it('允许空补丁与 completed 字段', () => {
    expect(taskUpdateSchema.safeParse({}).success).toBe(true);
    expect(taskUpdateSchema.safeParse({ completed: true }).success).toBe(true);
    expect(taskUpdateSchema.safeParse({ completed: 'yes' }).success).toBe(false);
  });

  it('PATCH 不携带 repeatRule 时不会被默认值覆盖', () => {
    const parsed = taskUpdateSchema.parse({ completed: true });
    expect(parsed.repeatRule).toBeUndefined();
    expect(parsed.desc).toBeUndefined();
    expect(parsed.priority).toBeUndefined();
  });
});

describe('preferenceUpdateSchema', () => {
  it('允许部分字段更新并校验取值范围', () => {
    expect(preferenceUpdateSchema.safeParse({ tone: 60 }).success).toBe(true);
    expect(preferenceUpdateSchema.safeParse({ tone: 120 }).success).toBe(false);
    expect(preferenceUpdateSchema.safeParse({ mood: 'focused' }).success).toBe(true);
    expect(preferenceUpdateSchema.safeParse({ mood: 'unknown' }).success).toBe(false);
  });
});

describe('chatRequestSchema', () => {
  it('支持 targetDate 规划明天', () => {
    const result = chatRequestSchema.safeParse({
      messages: [{ role: 'user', content: '帮我规划明天' }],
      localDate: '2026-10-24',
      targetDate: '2026-10-25',
    });
    expect(result.success).toBe(true);
  });

  it('拒绝空消息列表与非法 targetDate', () => {
    expect(chatRequestSchema.safeParse({ messages: [] }).success).toBe(false);
    expect(
      chatRequestSchema.safeParse({
        messages: [{ role: 'user', content: 'hi' }],
        targetDate: 'tomorrow',
      }).success,
    ).toBe(false);
  });
});

describe('habitToggleSchema', () => {
  it('兼容旧切换调用，也支持指定目标状态', () => {
    expect(habitToggleSchema.safeParse({ date: '2026-11-16' }).success).toBe(true);
    expect(habitToggleSchema.safeParse({ date: '2026-11-16', checked: true }).success).toBe(true);
    expect(habitToggleSchema.safeParse({ date: '2026-11-16', checked: false }).success).toBe(true);
  });

  it('拒绝非布尔 checked 与非法日期', () => {
    expect(habitToggleSchema.safeParse({ date: '2026-11-16', checked: 'yes' }).success).toBe(false);
    expect(habitToggleSchema.safeParse({ date: 'today', checked: true }).success).toBe(false);
  });
});
