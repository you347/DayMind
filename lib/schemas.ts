import { z } from 'zod';

export const MOODS = ['happy', 'sad', 'anxious', 'tired', 'focused', 'peaceful'] as const;

export const moodSchema = z.enum(MOODS);
export const taskColorSchema = z.enum(['blue', 'purple', 'slate']);
export const taskPrioritySchema = z.enum(['low', 'medium', 'high']);
export const repeatRuleSchema = z.enum(['none', 'daily', 'weekdays', 'weekly']);

/** 校验真实存在的日历日期，挡住 2026-02-31 / 2026-13-01 这类会被 Date 静默滚动的值 */
export function isRealDateKey(value: string): boolean {
  const [year, month, day] = value.split('-').map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
  );
}

export const dateKeySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD')
  .refine(isRealDateKey, '日期不存在');

/** 24 小时制 HH:mm，00:00–23:59 */
export const timeKeySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, '时间格式应为 HH:mm（00:00–23:59）');

/** 本地时间字符串（datetime-local 或 ISO），由客户端按本地时区解释 */
export const localDateTimeSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/, '时间格式应为 YYYY-MM-DDTHH:mm')
  .refine((value) => isRealDateKey(value.slice(0, 10)), '日期不存在')
  .refine((value) => timeKeySchema.safeParse(value.slice(11, 16)).success, '时间不存在');

/**
 * 模型偶尔会把时间写成 9:30 或带秒的 09:30:00，先归一化再校验，
 * 避免一个格式抖动就让整轮计划被 schema 拒绝。
 */
const normalizedTimeSchema = z
  .string()
  .trim()
  .transform((value) => {
    const match = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    return match ? `${match[1].padStart(2, '0')}:${match[2]}` : value;
  })
  .pipe(timeKeySchema);

/**
 * 模型给出的提醒时间格式并不可控：能解析就归一化成 YYYY-MM-DDTHH:mm，
 * 解析不了就丢弃这个字段（提醒是可选增强，不该让整轮计划失败）。
 */
export function normalizeReminderAt(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2})?$/);
  if (!match) return null;
  const candidate = `${match[1]}T${match[2]}`;
  return localDateTimeSchema.safeParse(candidate).success ? candidate : null;
}

/** AI 返回的单个任务：尽量宽容，缺省值在 schema 内补齐 */
export const aiTaskSchema = z.object({
  time: normalizedTimeSchema,
  title: z.string().min(1).max(80),
  desc: z.string().max(300).default(''),
  color: taskColorSchema.default('blue'),
  icon: z.string().max(30).default('Sparkles'),
  duration: z
    .string()
    .max(40)
    .nullish()
    .transform((value) => value ?? undefined),
  location: z
    .string()
    .max(60)
    .nullish()
    .transform((value) => value ?? undefined),
  priority: taskPrioritySchema.default('medium'),
  estimatedMinutes: z.number().int().min(5).max(720).optional(),
  /** 归一化后仍不合法的提醒时间直接置空，而不是拒绝整轮计划 */
  reminderAt: z
    .unknown()
    .optional()
    .transform((value) => normalizeReminderAt(value)),
});

export const aiMetaSchema = z.object({
  mood: moodSchema,
  energy: z.number().int().min(0).max(100),
});

/** AI 返回的单个新建习惯（与 habitCreateSchema 字段对齐，图标取习惯页支持的枚举） */
export const aiHabitSchema = z.object({
  name: z.string().trim().min(1).max(30),
  icon: z
    .enum(['Droplets', 'BookOpen', 'Dumbbell', 'Moon', 'Pill', 'PenLine', 'Apple', 'Bike'])
    .default('Droplets'),
  color: z
    .enum(['blue', 'purple', 'green', 'rose', 'slate'])
    .default('blue'),
});

export type AiHabit = z.infer<typeof aiHabitSchema>;

/**
 * 操作指令只能引用上下文注入时分配的短 ID（#1..#n），
 * 服务端再映射回真实任务并强制 userId 归属校验——模型既拿不到、也引用不了别人的数据。
 * 模型常把编号写成数字或带 # 的字符串，这里统一归一化。
 */
const opTargetSchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim().replace(/^#/, ''))
  .refine((value) => /^\d{1,3}$/.test(value), '目标应为上下文中的任务编号，如 3 或 #3');

/** 模型对「没填的可选字段」经常显式输出 null，统一收敛成 undefined 且保持字段可选 */
const optionalTimeSchema = normalizedTimeSchema
  .nullish()
  .transform((value) => value ?? undefined)
  .optional();
const optionalDateSchema = dateKeySchema
  .nullish()
  .transform((value) => value ?? undefined)
  .optional();
const optionalBoolSchema = z
  .boolean()
  .nullish()
  .transform((value) => value ?? undefined)
  .optional();
const optionalTextSchema = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value && value.length > 0 ? value : undefined))
    .optional();

/** AI 可执行的操作指令：服务端白名单执行，未知类型在 schema 层就被拒绝 */
export const aiOpSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('complete_task'), target: opTargetSchema }),
  z.object({ type: z.literal('uncomplete_task'), target: opTargetSchema }),
  z.object({
    type: z.literal('update_task'),
    target: opTargetSchema,
    /** 至少改一项才有意义，全空由服务端按失败处理 */
    time: optionalTimeSchema,
    title: optionalTextSchema(80),
    date: optionalDateSchema,
  }),
  z.object({ type: z.literal('delete_task'), target: opTargetSchema }),
  z.object({
    type: z.literal('toggle_habit_check'),
    /** 按名称匹配（忽略大小写），比让模型记 habit id 更稳 */
    habit: z.string().trim().min(1).max(30),
    date: optionalDateSchema,
    checked: optionalBoolSchema,
  }),
  z.object({
    type: z.literal('create_recurring_task'),
    title: z.string().trim().min(1).max(80),
    time: normalizedTimeSchema,
    repeatRule: z.enum(['daily', 'weekdays', 'weekly']),
    desc: z.string().max(300).nullish().transform((value) => value ?? ''),
    startDate: optionalDateSchema,
    estimatedMinutes: z.number().int().min(5).max(720).nullish().transform((v) => v ?? undefined),
  }),
  z.object({
    type: z.literal('update_preferences'),
    tone: z
      .number()
      .int()
      .min(0)
      .max(100)
      .nullish()
      .transform((v) => v ?? undefined)
      .optional(),
    detailed: optionalBoolSchema,
    city: optionalTextSchema(40),
  }),
]);

export type AiOp = z.infer<typeof aiOpSchema>;

/** 模型必须输出的完整结构 */
export const aiOutputSchema = z.object({
  /** 模型偶发漏掉 reply：接受缺省，展示层会兜底固定文案 */
  reply: z.string().max(2000).default(''),
  plan: z.array(aiTaskSchema).max(20).nullable().optional(),
  /** 用户想养成/创建习惯时输出，习惯无具体时间，由用户每日打卡 */
  habits: z.array(aiHabitSchema).max(5).nullable().optional(),
  /** 对已有数据的操作（完成/改时间/删除/打卡/建重复任务/改偏好） */
  ops: z.array(aiOpSchema).max(10).nullable().optional(),
  meta: aiMetaSchema.nullable().optional(),
});

export type AiOutput = z.infer<typeof aiOutputSchema>;

/** 前端 -> /api/chat 的请求体 */
export const chatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(4000),
      }),
    )
    .min(1)
    .max(30),
  /** 客户端本地日期（YYYY-MM-DD），用于给计划任务打上正确日期 */
  localDate: dateKeySchema.optional(),
  /** 客户端当前本地时间（HH:mm），避免把今日任务安排到过去 */
  localTime: timeKeySchema.optional(),
  /** 本次计划的目标日期，不传则等于 localDate（支持“规划明天”） */
  targetDate: dateKeySchema.optional(),
  /** 用户偏好：影响 AI 的语气与计划详细程度 */
  preferences: z
    .object({
      tone: z.number().int().min(0).max(100),
      detailed: z.boolean(),
    })
    .optional(),
  /** 流式响应（SSE 逐字上屏），不传则走一次性 JSON 响应 */
  stream: z.boolean().optional(),
  /** plan = 日常规划（默认）；review = 晚间复盘；weekly-review = 近 7 天洞察周报 */
  mode: z.enum(['plan', 'review', 'weekly-review']).optional(),
});

export type ChatRequest = z.infer<typeof chatRequestSchema>;

/** 任务公共字段（不声明默认值，避免 PATCH 时把缺省字段一并覆盖） */
const taskFieldsSchema = z.object({
  title: z.string().trim().min(1, '任务名称不能为空').max(80),
  date: dateKeySchema,
  time: timeKeySchema,
  desc: z.string().max(300),
  priority: taskPrioritySchema,
  estimatedMinutes: z.number().int().min(5).max(720).optional(),
  duration: z.string().max(40).optional(),
  location: z.string().max(60).optional(),
  reminderAt: localDateTimeSchema.nullable().optional(),
});

/** 前端 -> /api/tasks 的创建请求 */
export const taskDraftSchema = taskFieldsSchema.extend({
  desc: z.string().max(300).default(''),
  priority: taskPrioritySchema.default('medium'),
  repeatRule: repeatRuleSchema.default('none'),
});

/** PATCH /api/tasks/[id] 允许的字段 */
export const taskUpdateSchema = taskFieldsSchema.partial().extend({
  completed: z.boolean().optional(),
  repeatRule: repeatRuleSchema.optional(),
});

/** POST /api/tasks/restore：撤销 AI 删除时携带的快照 token */
export const restoreTasksSchema = z.object({
  tokens: z.array(z.string().trim().min(1).max(64)).min(1).max(10),
});

/** TaskDeletion.snapshot 的结构；只由服务端写入，恢复前仍做一次校验 */
export const taskDeletionSnapshotSchema = z.object({
  id: z.string().min(1).max(64),
  date: dateKeySchema,
  time: timeKeySchema,
  title: z.string().max(80),
  desc: z.string().max(300),
  color: taskColorSchema,
  icon: z.string().max(30),
  duration: z.string().max(40).nullable(),
  location: z.string().max(60).nullable(),
  completed: z.boolean(),
  priority: taskPrioritySchema,
  estimatedMinutes: z.number().int().min(5).max(720).nullable(),
  reminderAt: z.string().max(32).nullable(),
  source: z.string().max(16),
  repeatRule: repeatRuleSchema,
  createdAt: z.string().datetime(),
  subtasks: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        title: z.string().max(200),
        completed: z.boolean(),
        position: z.number().int(),
      }),
    )
    .max(50),
});

/** PATCH /api/preferences 允许的字段 */
export const preferenceUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(24),
    tone: z.number().int().min(0).max(100),
    detailed: z.boolean(),
    energy: z.number().int().min(0).max(100),
    mood: moodSchema,
    reminderSound: z.boolean(),
    /** 天气城市；空字符串表示使用服务端 WEATHER_CITY */
    city: z.string().trim().max(40),
  })
  .partial();

/** 前端 -> /api/focus 的专注会话记录 */
export const focusSessionSchema = z.object({
  taskId: z.string().min(1).max(64),
  /** 会话开始时间（ISO，UTC） */
  startedAt: z.string().datetime(),
  /** 实际专注时长（毫秒） */
  durationMs: z.number().int().min(1000).max(8 * 60 * 60 * 1000),
  /** 是否自然完成 */
  completed: z.boolean(),
});

/** 习惯卡片配色 */
export const habitColorSchema = z.enum(['blue', 'purple', 'green', 'rose', 'slate']);

/** 前端 -> /api/habits 的创建请求 */
export const habitCreateSchema = z.object({
  name: z.string().trim().min(1, '习惯名不能为空').max(30),
  icon: z.string().max(30).default('Droplets'),
  color: habitColorSchema.default('blue'),
});

/** PATCH /api/habits/[id] 允许的字段 */
export const habitUpdateSchema = habitCreateSchema.partial();

/** 前端 -> /api/keys 的创建请求（外部智能体接入凭证） */
export const apiKeyCreateSchema = z.object({
  name: z.string().trim().min(1, '给这个 Key 起个名字').max(40, '名称最多 40 个字符'),
});

/** POST /api/habits/[id]/toggle 的请求体：切换某天打卡，checked 可指定目标状态 */
export const habitToggleSchema = z.object({
  date: dateKeySchema,
  checked: z.boolean().optional(),
});

/** 前端 -> /api/tasks/[id]/subtasks 的创建请求 */
export const subtaskCreateSchema = z.object({
  title: z.string().trim().min(1, '子任务不能为空').max(80),
});

/** PATCH /api/subtasks/[id] 允许的字段 */
export const subtaskUpdateSchema = z.object({
  title: z.string().trim().min(1, '子任务不能为空').max(80).optional(),
  completed: z.boolean().optional(),
});

/** Web Push 订阅（PushSubscription.toJSON 的结构子集） */
export const pushSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .url('推送地址不合法')
    .max(2048)
    .refine((value) => value.startsWith('https://'), '推送地址必须使用 https'),
  keys: z.object({
    p256dh: z.string().min(1).max(512),
    auth: z.string().min(1).max(512),
  }),
});

/** 取消 Web Push 订阅：只需要 endpoint */
export const pushUnsubscribeSchema = z.object({
  endpoint: z.string().url('推送地址不合法').max(2048),
});

/** Electron 桌面壳设备标识（本地随机 hex，持久化在用户数据目录） */
export const desktopDeviceIdSchema = z
  .string()
  .regex(/^[a-f0-9]{16,64}$/i, '设备标识不合法');
