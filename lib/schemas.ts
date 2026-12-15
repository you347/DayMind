import { z } from 'zod';

export const MOODS = ['happy', 'sad', 'anxious', 'tired', 'focused', 'peaceful'] as const;

export const moodSchema = z.enum(MOODS);
export const taskColorSchema = z.enum(['blue', 'purple', 'slate']);
export const taskPrioritySchema = z.enum(['low', 'medium', 'high']);
export const repeatRuleSchema = z.enum(['none', 'daily', 'weekdays', 'weekly']);
export const notificationLevelSchema = z.enum(['info', 'success', 'warning']);

/** 外部智能体 -> POST /api/notifications */
export const notificationCreateSchema = z.object({
  title: z.string().trim().min(1, '通知标题不能为空').max(80),
  body: z.string().trim().max(1000).default(''),
  level: notificationLevelSchema.default('info'),
  dedupeKey: z.string().trim().min(1).max(160).optional(),
  expiresAt: z.string().datetime({ offset: true }).optional(),
});

/** PATCH /api/notifications/[id]：目前只支持标记已读 */
export const notificationUpdateSchema = z.object({
  read: z.literal(true),
});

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

/** 习惯页支持的图标与配色：AI 只能从这里选，避免出现无法渲染的值 */
export const habitIconSchema = z.enum([
  'Droplets',
  'BookOpen',
  'Dumbbell',
  'Moon',
  'Pill',
  'PenLine',
  'Apple',
  'Bike',
]);
export const habitColorSchema = z.enum(['blue', 'purple', 'green', 'rose', 'slate']);

/** AI 返回的单个新建习惯（与 habitCreateSchema 字段对齐，图标取习惯页支持的枚举） */
export const aiHabitSchema = z.object({
  name: z.string().trim().min(1).max(30),
  icon: habitIconSchema.default('Droplets'),
  color: habitColorSchema.default('blue'),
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

const optionalPrioritySchema = taskPrioritySchema
  .nullish()
  .transform((value) => value ?? undefined)
  .optional();

const optionalEstimatedMinutesSchema = z
  .number()
  .int()
  .min(5)
  .max(720)
  .nullish()
  .transform((value) => value ?? undefined)
  .optional();

const optionalHabitIconSchema = habitIconSchema
  .nullish()
  .transform((value) => value ?? undefined)
  .optional();

const optionalHabitColorSchema = habitColorSchema
  .nullish()
  .transform((value) => value ?? undefined)
  .optional();

/** 提醒时间：能解析就归一化，解析不了就丢弃——提醒是增强项，不该让整条指令失败 */
const optionalReminderSchema = z
  .unknown()
  .optional()
  .transform((value) =>
    value === undefined || value === null ? undefined : (normalizeReminderAt(value) ?? undefined),
  );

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
    desc: optionalTextSchema(300),
    priority: optionalPrioritySchema,
    estimatedMinutes: optionalEstimatedMinutesSchema,
    location: optionalTextSchema(60),
    reminderAt: optionalReminderSchema,
  }),
  z.object({ type: z.literal('delete_task'), target: opTargetSchema }),
  /** 一次性任务：补上「只加一条，不动当天其它安排」的缺口 */
  z.object({
    type: z.literal('create_task'),
    title: z.string().trim().min(1).max(80),
    time: normalizedTimeSchema,
    /** 不传按今天处理；执行时会拒绝今天已过去的时间 */
    date: optionalDateSchema,
    desc: z
      .string()
      .max(300)
      .nullish()
      .transform((value) => value ?? ''),
    priority: taskPrioritySchema
      .nullish()
      .transform((value) => value ?? 'medium')
      .optional(),
    estimatedMinutes: optionalEstimatedMinutesSchema,
    location: optionalTextSchema(60),
  }),
  /** 给已有任务拆一条子任务 */
  z.object({
    type: z.literal('add_subtask'),
    target: opTargetSchema,
    title: z.string().trim().min(1).max(80),
  }),
  z.object({
    type: z.literal('toggle_habit_check'),
    /** 按名称匹配（忽略大小写），比让模型记 habit id 更稳 */
    habit: z.string().trim().min(1).max(30),
    date: optionalDateSchema,
    checked: optionalBoolSchema,
  }),
  /** 改习惯本身（不是打卡）：改名、换图标、换配色 */
  z.object({
    type: z.literal('update_habit'),
    /** 用于匹配现有习惯的名称 */
    habit: z.string().trim().min(1).max(30),
    name: optionalTextSchema(30),
    icon: optionalHabitIconSchema,
    color: optionalHabitColorSchema,
  }),
  z.object({
    type: z.literal('delete_habit'),
    habit: z.string().trim().min(1).max(30),
  }),
  z.object({
    type: z.literal('create_recurring_task'),
    title: z.string().trim().min(1).max(80),
    time: normalizedTimeSchema,
    repeatRule: z.enum(['daily', 'weekdays', 'weekly']),
    desc: z.string().max(300).nullish().transform((value) => value ?? ''),
    startDate: optionalDateSchema,
    estimatedMinutes: z
      .number()
      .int()
      .min(5)
      .max(720)
      .nullish()
      .transform((v) => v ?? undefined),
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
  /** 临时指定模型配置；不传用用户默认 Provider，再回落到环境变量 */
  providerId: z.string().trim().max(64).optional(),
  /** always = 先返回待执行内容让人确认；auto = 直接落库（默认） */
  confirm: z.enum(['auto', 'always']).optional(),
  /** 确认执行时回传预览 id；命中服务端暂存后直接落库，不再调用模型 */
  previewId: z.string().trim().max(64).optional(),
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
  /** 固定时间（课程/会议）：一键重排时不移动 */
  fixed: z.boolean().optional(),
  /** 归属目标；显式 null 表示脱离目标 */
  goalId: z.string().max(64).nullable().optional(),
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
    /** 浏览器定位纬度；null 表示清除 */
    latitude: z.number().min(-90).max(90).nullable(),
    /** 浏览器定位经度；null 表示清除 */
    longitude: z.number().min(-180).max(180).nullable(),
    /** AI 产出计划时是否先预览再落库 */
    confirmBeforeApply: z.boolean(),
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

/** 前端 -> /api/habits 的创建请求 */
export const habitCreateSchema = z.object({
  name: z.string().trim().min(1, '习惯名不能为空').max(30),
  icon: z.string().max(30).default('Droplets'),
  color: habitColorSchema.default('blue'),
});

/** PATCH /api/habits/[id] 允许的字段
 *  icon / color 重新声明为无默认值：partial() 不会去掉 default，
 *  只改名字时会把图标和配色一起重置。 */
export const habitUpdateSchema = habitCreateSchema.partial().extend({
  icon: z.string().max(30).optional(),
  color: habitColorSchema.optional(),
});

/** 前端 -> /api/keys 的创建请求（外部智能体接入凭证） */
export const apiKeyCreateSchema = z.object({
  name: z.string().trim().min(1, '给这个 Key 起个名字').max(40, '名称最多 40 个字符'),
  /** 不传默认 write：能做业务读写，但不能导出数据、不能管理凭证 */
  scope: z.enum(['read', 'write', 'admin']).default('write'),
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

// ───────────────────────────── V3 ─────────────────────────────

/** 只校验是不是 http(s) URL；私网/协议/元数据地址的限制在 lib/ai/guard-url.ts */
const httpUrlSchema = z
  .string()
  .trim()
  .min(1, '模型地址不能为空')
  .max(300)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }, '模型地址必须是 http(s) URL');

export const aiProviderKindSchema = z.enum(['local', 'cloud']);

/** 新增模型配置；apiKey 只写不读，传空字符串表示清除 */
export const aiProviderCreateSchema = z.object({
  name: z.string().trim().min(1, '给这个模型配置起个名字').max(40),
  kind: aiProviderKindSchema.default('cloud'),
  baseUrl: httpUrlSchema,
  apiKey: z.string().trim().max(300).optional(),
  model: z.string().trim().min(1, '模型名不能为空').max(120),
  isDefault: z.boolean().optional(),
});

/** PATCH /api/ai/providers/[id]：所有字段可选
 *  kind 必须重新声明为无默认值：否则只改 isDefault 时会被填成 cloud，
 *  进而拿 local 的 http 地址去跑 cloud 的 https 校验，误报 AI_PROVIDER_INVALID_URL。 */
export const aiProviderUpdateSchema = aiProviderCreateSchema
  .partial()
  .extend({ kind: aiProviderKindSchema.optional() });

/** 日记按日期 upsert：一天一条，可反复编辑 */
export const journalUpsertSchema = z.object({
  date: dateKeySchema,
  content: z.string().max(5000, '日记最多 5000 字').default(''),
  mood: moodSchema
    .nullish()
    .transform((value) => value ?? undefined)
    .optional(),
  energy: z
    .number()
    .int()
    .min(0)
    .max(100)
    .nullish()
    .transform((value) => value ?? undefined)
    .optional(),
});

/** 全局搜索关键词：1–50 个字符；LIKE 通配符由 lib/search.ts 在查询前清理 */
export const searchQuerySchema = z
  .string()
  .trim()
  .min(1, '请输入搜索关键词')
  .max(50, '搜索关键词最多 50 个字符');

export const goalStatusSchema = z.enum(['active', 'done', 'archived']);
export const goalColorSchema = habitColorSchema;

export const goalCreateSchema = z.object({
  title: z.string().trim().min(1, '目标名称不能为空').max(60),
  desc: z.string().max(300).default(''),
  color: goalColorSchema.default('blue'),
  targetDate: dateKeySchema
    .nullish()
    .transform((value) => value ?? undefined)
    .optional(),
});

/** PATCH /api/goals/[id]：color 必须去掉默认值，否则只改状态会把配色重置成 blue */
export const goalUpdateSchema = goalCreateSchema.partial().extend({
  color: goalColorSchema.optional(),
  status: goalStatusSchema.optional(),
});

/** POST /api/tasks/reschedule：只允许调整一天的弹性任务 */
export const rescheduleRequestSchema = z.object({
  date: dateKeySchema,
  /** 不传则读 preferences.energy */
  energy: z.number().int().min(0).max(100).optional(),
  dayStart: timeKeySchema.optional(),
  dayEnd: timeKeySchema.optional(),
});

/** POST /api/calendar/import：文本直接传，前端读文件后塞进来 */
export const icsImportSchema = z.object({
  ics: z.string().min(1, '文件内容为空').max(512 * 1024, '文件超过 512KB'),
  goalId: z.string().max(64).optional(),
});

/** POST /api/inbox/[token]：无会话写入只需标题 */
export const inboxCaptureSchema = z.object({
  title: z.string().trim().min(1, '写一句话再提交').max(80),
  date: dateKeySchema.optional(),
  time: timeKeySchema.optional(),
});

/** POST /api/templates/apply */
export const templateApplySchema = z.object({
  id: z.string().trim().min(1).max(40),
  startDate: dateKeySchema.optional(),
});

/** Electron 桌面壳设备标识（本地随机 hex，持久化在用户数据目录） */
export const desktopDeviceIdSchema = z
  .string()
  .regex(/^[a-f0-9]{16,64}$/i, '设备标识不合法');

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
