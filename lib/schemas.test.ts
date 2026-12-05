import { describe, expect, it } from 'vitest';
import {
  aiOpSchema,
  aiOutputSchema,
  aiProviderCreateSchema,
  aiProviderUpdateSchema,
  aiTaskSchema,
  chatRequestSchema,
  goalCreateSchema,
  goalUpdateSchema,
  habitToggleSchema,
  habitUpdateSchema,
  icsImportSchema,
  inboxCaptureSchema,
  journalUpsertSchema,
  notificationCreateSchema,
  notificationUpdateSchema,
  preferenceUpdateSchema,
  rescheduleRequestSchema,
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

describe('notificationCreateSchema', () => {
  it('接受通知并补齐默认级别与正文', () => {
    const result = notificationCreateSchema.parse({
      title: '  任务回顾  ',
      dedupeKey: 'verbot:task-1:run-1',
      expiresAt: '2026-11-28T10:00:00Z',
    });
    expect(result.title).toBe('任务回顾');
    expect(result.body).toBe('');
    expect(result.level).toBe('info');
  });

  it('拒绝空标题、非法级别与非法过期时间', () => {
    expect(notificationCreateSchema.safeParse({ title: ' ' }).success).toBe(false);
    expect(notificationCreateSchema.safeParse({ title: '提醒', level: 'urgent' }).success).toBe(false);
    expect(notificationCreateSchema.safeParse({ title: '提醒', expiresAt: 'tomorrow' }).success).toBe(false);
  });
});

describe('notificationUpdateSchema', () => {
  it('只接受标记已读', () => {
    expect(notificationUpdateSchema.safeParse({ read: true }).success).toBe(true);
    expect(notificationUpdateSchema.safeParse({ read: false }).success).toBe(false);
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
      localTime: '21:32',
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

describe('日期与时间的边界校验', () => {
  const base = { title: '任务', date: '2026-10-24', time: '09:30' };

  it('拒绝不存在的日期，而不是让 Date 静默滚动', () => {
    expect(taskDraftSchema.safeParse({ ...base, date: '2026-02-31' }).success).toBe(false);
    expect(taskDraftSchema.safeParse({ ...base, date: '2026-13-01' }).success).toBe(false);
    expect(taskDraftSchema.safeParse({ ...base, date: '2026-02-28' }).success).toBe(true);
  });

  it('拒绝越界的时刻', () => {
    expect(taskDraftSchema.safeParse({ ...base, time: '25:00' }).success).toBe(false);
    expect(taskDraftSchema.safeParse({ ...base, time: '09:60' }).success).toBe(false);
    expect(taskDraftSchema.safeParse({ ...base, time: '23:59' }).success).toBe(true);
  });
});

describe('aiTaskSchema 归一化', () => {
  it('把 9:30 这类写法补零成 09:30', () => {
    expect(aiTaskSchema.parse({ time: '9:30', title: '写周报' }).time).toBe('09:30');
  });

  it('接受带秒的时间', () => {
    expect(aiTaskSchema.parse({ time: '09:30:00', title: '写周报' }).time).toBe('09:30');
  });

  it('仍然拒绝真正非法的时刻', () => {
    expect(aiTaskSchema.safeParse({ time: '25:00', title: '写周报' }).success).toBe(false);
    expect(aiTaskSchema.safeParse({ time: '上午', title: '写周报' }).success).toBe(false);
  });

  it('可解析的提醒时间归一化为 YYYY-MM-DDTHH:mm', () => {
    const parsed = aiTaskSchema.parse({
      time: '09:30',
      title: '写周报',
      reminderAt: '2026-11-17 08:50',
    });
    expect(parsed.reminderAt).toBe('2026-11-17T08:50');
  });

  it('提醒时间不可解析时丢弃字段，而不是拒绝整轮计划', () => {
    expect(aiTaskSchema.parse({ time: '09:30', title: 'x', reminderAt: '明天早上' }).reminderAt).toBeNull();
    expect(
      aiTaskSchema.parse({ time: '09:30', title: 'x', reminderAt: '2026-02-31T08:00' }).reminderAt,
    ).toBeNull();
    expect(aiTaskSchema.parse({ time: '09:30', title: 'x' }).reminderAt).toBeNull();
  });
});

describe('aiOutputSchema 习惯字段', () => {
  const base = { reply: '好的' };

  it('接受 habits 数组并给缺省字段补齐默认值', () => {
    const parsed = aiOutputSchema.parse({
      ...base,
      habits: [{ name: ' 每天打一小时篮球 ' }],
    });
    expect(parsed.habits).toEqual([{ name: '每天打一小时篮球', icon: 'Droplets', color: 'blue' }]);
  });

  it('接受合法的图标与配色', () => {
    const parsed = aiOutputSchema.parse({
      ...base,
      habits: [{ name: '晨跑', icon: 'Bike', color: 'green' }],
    });
    expect(parsed.habits?.[0]).toEqual({ name: '晨跑', icon: 'Bike', color: 'green' });
  });

  it('拒绝不支持的图标与配色，避免落库后前端无法映射', () => {
    const bad = aiOutputSchema.safeParse({
      ...base,
      habits: [{ name: '晨跑', icon: 'Basketball', color: 'orange' }],
    });
    expect(bad.success).toBe(false);
  });

  it('habits 为 null 或缺省同样合法（非习惯类请求）', () => {
    expect(aiOutputSchema.safeParse({ ...base, habits: null }).success).toBe(true);
    expect(aiOutputSchema.safeParse({ ...base }).success).toBe(true);
  });

  it('空名习惯被拒绝', () => {
    expect(aiOutputSchema.safeParse({ ...base, habits: [{ name: '  ' }] }).success).toBe(false);
  });
});

describe('aiOpSchema 操作指令', () => {
  const parseOp = (op: unknown) => aiOpSchema.safeParse(op);

  it('任务类指令只接受数字短 ID（#3 与 3 等价）', () => {
    const withHash = parseOp({ type: 'complete_task', target: '#3' });
    expect(withHash.success).toBe(true);
    expect(withHash.success && 'target' in withHash.data ? withHash.data.target : null).toBe('3');
    expect(parseOp({ type: 'delete_task', target: '3' }).success).toBe(true);
    expect(parseOp({ type: 'complete_task', target: 'cm3abc' }).success).toBe(false);
  });

  it('update_task 可改时间/标题/日期', () => {
    const parsed = parseOp({
      type: 'update_task',
      target: '2',
      time: '9:30',
      title: '项目复盘会',
      date: '2026-11-20',
    });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.type === 'update_task' && parsed.data.time).toBe('09:30');
  });

  it('update_task 支持备注/优先级/时长/地点/提醒', () => {
    const parsed = parseOp({
      type: 'update_task',
      target: '2',
      desc: '带上笔记本',
      priority: 'high',
      estimatedMinutes: 45,
      location: '三楼会议室',
      reminderAt: '2026-11-20T14:30',
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success || parsed.data.type !== 'update_task') throw new Error('应通过校验');
    expect(parsed.data.priority).toBe('high');
    expect(parsed.data.estimatedMinutes).toBe(45);
    expect(parsed.data.reminderAt).toBe('2026-11-20T14:30');
    // 解析不了的提醒时间被丢弃，而不是让整条指令失败
    const badReminder = parseOp({ type: 'update_task', target: '2', reminderAt: '明早' });
    expect(badReminder.success).toBe(true);
    expect(badReminder.success && badReminder.data.type === 'update_task' && badReminder.data.reminderAt).toBe(
      undefined,
    );
  });

  it('create_task 只需标题与时间，日期可缺省', () => {
    const parsed = parseOp({ type: 'create_task', title: '临时会议', time: '15:00' });
    expect(parsed.success).toBe(true);
    expect(parseOp({ type: 'create_task', title: '临时会议', time: '15:00', date: '2026-11-26' }).success).toBe(
      true,
    );
    expect(parseOp({ type: 'create_task', title: '临时会议' }).success).toBe(false);
    expect(parseOp({ type: 'create_task', title: '临时会议', time: '25:00' }).success).toBe(false);
  });

  it('add_subtask 必须带目标与标题', () => {
    expect(parseOp({ type: 'add_subtask', target: '#4', title: '写提纲' }).success).toBe(true);
    expect(parseOp({ type: 'add_subtask', target: '#4' }).success).toBe(false);
  });

  it('习惯可改名/换图标/删除，图标与配色限定枚举', () => {
    expect(parseOp({ type: 'update_habit', habit: '阅读', name: '读书' }).success).toBe(true);
    expect(
      parseOp({ type: 'update_habit', habit: '阅读', icon: 'BookOpen', color: 'purple' }).success,
    ).toBe(true);
    expect(parseOp({ type: 'update_habit', habit: '阅读', icon: 'Rocket' }).success).toBe(false);
    expect(parseOp({ type: 'delete_habit', habit: '阅读' }).success).toBe(true);
    expect(parseOp({ type: 'delete_habit', habit: '' }).success).toBe(false);
  });

  it('打卡指令按习惯名匹配，日期可选', () => {
    expect(parseOp({ type: 'toggle_habit_check', habit: '喝水' }).success).toBe(true);
    expect(
      parseOp({ type: 'toggle_habit_check', habit: '喝水', date: '2026-11-19', checked: true })
        .success,
    ).toBe(true);
    expect(parseOp({ type: 'toggle_habit_check', habit: '喝水', date: '2026-02-31' }).success).toBe(
      false,
    );
  });

  it('重复任务只允许 daily/weekdays/weekly', () => {
    expect(
      parseOp({ type: 'create_recurring_task', title: '跑步', time: '19:00', repeatRule: 'weekly' })
        .success,
    ).toBe(true);
    expect(
      parseOp({ type: 'create_recurring_task', title: '跑步', time: '19:00', repeatRule: 'none' })
        .success,
    ).toBe(false);
  });

  it('偏好指令只允许 tone/detailed/city 三个字段', () => {
    const parsed = parseOp({ type: 'update_preferences', tone: 80, detailed: true, city: '深圳' });
    expect(parsed.success).toBe(true);
    expect(parseOp({ type: 'update_preferences', tone: 101 }).success).toBe(false);
  });

  it('未知指令类型被拒绝（白名单）', () => {
    expect(parseOp({ type: 'drop_database', target: '1' }).success).toBe(false);
  });

  it('aiOutputSchema 中 ops 最多 10 条，缺省/null 合法', () => {
    const ops = Array.from({ length: 11 }, (_, index) => ({
      type: 'complete_task' as const,
      target: String(index + 1),
    }));
    expect(aiOutputSchema.safeParse({ reply: 'x', ops }).success).toBe(false);
    expect(aiOutputSchema.safeParse({ reply: 'x', ops: ops.slice(0, 10) }).success).toBe(true);
    expect(aiOutputSchema.safeParse({ reply: 'x', ops: null }).success).toBe(true);
    expect(aiOutputSchema.safeParse({ reply: 'x' }).success).toBe(true);
  });
});

describe('V3 契约 schema', () => {
  it('aiProviderCreateSchema：cloud 与 local 都接受，非 http 地址拒绝', () => {
    expect(
      aiProviderCreateSchema.safeParse({
        name: 'DeepSeek',
        kind: 'cloud',
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
      }).success,
    ).toBe(true);
    expect(
      aiProviderCreateSchema.safeParse({
        name: '本机 llama.cpp',
        kind: 'local',
        baseUrl: 'http://127.0.0.1:8080/v1',
        model: 'daymind',
      }).success,
    ).toBe(true);
    expect(
      aiProviderCreateSchema.safeParse({
        name: 'x',
        baseUrl: 'ftp://example.com',
        model: 'm',
      }).success,
    ).toBe(false);
    expect(
      aiProviderCreateSchema.safeParse({
        name: 'x',
        baseUrl: 'https://example.com/v1',
        model: '   ',
      }).success,
    ).toBe(false);
  });

  it('aiProviderCreateSchema：不传 kind 默认 cloud', () => {
    const parsed = aiProviderCreateSchema.parse({
      name: 'x',
      baseUrl: 'https://a.com/v1',
      model: 'm',
    });
    expect(parsed.kind).toBe('cloud');
  });

  it('aiProviderUpdateSchema：允许空对象与部分字段', () => {
    expect(aiProviderUpdateSchema.safeParse({}).success).toBe(true);
    expect(aiProviderUpdateSchema.safeParse({ model: 'qwen-plus' }).success).toBe(true);
    expect(aiProviderUpdateSchema.safeParse({ baseUrl: 'not-a-url' }).success).toBe(false);
  });

  it('journalUpsertSchema：内容上限 5000，日期必须真实', () => {
    expect(
      journalUpsertSchema.safeParse({ date: '2026-11-25', content: '今天还行' }).success,
    ).toBe(true);
    expect(
      journalUpsertSchema.safeParse({ date: '2026-11-25', content: 'x'.repeat(5001) }).success,
    ).toBe(false);
    expect(journalUpsertSchema.safeParse({ date: '2026-02-31', content: '' }).success).toBe(false);
    expect(journalUpsertSchema.parse({ date: '2026-11-25' }).content).toBe('');
  });

  it('goalCreateSchema / goalUpdateSchema：状态只允许三种', () => {
    expect(goalCreateSchema.safeParse({ title: '期末复习' }).success).toBe(true);
    expect(goalCreateSchema.safeParse({ title: '  ' }).success).toBe(false);
    expect(goalUpdateSchema.safeParse({ status: 'done' }).success).toBe(true);
    expect(goalUpdateSchema.safeParse({ status: 'deleted' }).success).toBe(false);
  });

  it('rescheduleRequestSchema：日期必填，时间格式受限', () => {
    expect(rescheduleRequestSchema.safeParse({ date: '2026-11-25' }).success).toBe(true);
    expect(rescheduleRequestSchema.safeParse({ date: '2026-11-25', dayEnd: '25:00' }).success).toBe(
      false,
    );
    expect(rescheduleRequestSchema.safeParse({}).success).toBe(false);
  });

  it('icsImportSchema：空内容与超 512KB 拒绝', () => {
    expect(icsImportSchema.safeParse({ ics: 'BEGIN:VCALENDAR' }).success).toBe(true);
    expect(icsImportSchema.safeParse({ ics: '' }).success).toBe(false);
    expect(icsImportSchema.safeParse({ ics: 'x'.repeat(512 * 1024 + 1) }).success).toBe(false);
  });

  it('inboxCaptureSchema：只要一句话', () => {
    expect(inboxCaptureSchema.safeParse({ title: '买牛奶' }).success).toBe(true);
    expect(inboxCaptureSchema.safeParse({ title: '   ' }).success).toBe(false);
    expect(inboxCaptureSchema.safeParse({ title: '买牛奶', time: '8:00' }).success).toBe(false);
  });

  it('taskDraftSchema 接受 fixed 与 goalId', () => {
    const parsed = taskDraftSchema.parse({
      title: '上课',
      date: '2026-11-26',
      time: '08:00',
      fixed: true,
      goalId: 'g1',
    });
    expect(parsed.fixed).toBe(true);
    expect(parsed.goalId).toBe('g1');
  });

  it('taskUpdateSchema 允许把 goalId 置空', () => {
    expect(taskUpdateSchema.safeParse({ goalId: null }).success).toBe(true);
    expect(taskUpdateSchema.safeParse({ fixed: false }).success).toBe(true);
  });

  it('chatRequestSchema 接受 providerId 与 confirm', () => {
    const parsed = chatRequestSchema.parse({
      messages: [{ role: 'user', content: '排一下今天' }],
      providerId: 'p1',
      confirm: 'always',
    });
    expect(parsed.confirm).toBe('always');
    expect(parsed.providerId).toBe('p1');
    expect(
      chatRequestSchema.safeParse({ messages: [{ role: 'user', content: 'x' }], confirm: 'maybe' })
        .success,
    ).toBe(false);
  });

  it('preferenceUpdateSchema 接受 confirmBeforeApply', () => {
    expect(preferenceUpdateSchema.safeParse({ confirmBeforeApply: false }).success).toBe(true);
  });

  it('PATCH schema 不会带入 create 的默认值', () => {
    // 只改 isDefault 时不能凭空长出 kind='cloud'，否则会拿 local 地址跑 https 校验
    const provider = aiProviderUpdateSchema.parse({ isDefault: true });
    expect(provider.kind).toBeUndefined();
    expect(provider).toEqual({ isDefault: true });

    // 只改状态时不能把配色重置成默认 blue
    const goal = goalUpdateSchema.parse({ status: 'done' });
    expect(goal.color).toBeUndefined();

    // 只改名字时不能把图标和配色一起重置
    const habit = habitUpdateSchema.parse({ name: '阅读' });
    expect(habit.icon).toBeUndefined();
    expect(habit.color).toBeUndefined();
  });
});
