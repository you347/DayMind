import { z } from 'zod';

export const MOODS = ['happy', 'sad', 'anxious', 'tired', 'focused', 'peaceful'] as const;

export const moodSchema = z.enum(MOODS);
export const taskColorSchema = z.enum(['blue', 'purple', 'slate']);
export const taskPrioritySchema = z.enum(['low', 'medium', 'high']);
export const repeatRuleSchema = z.enum(['none', 'daily', 'weekdays', 'weekly']);

export const dateKeySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD');

/** 本地时间字符串（datetime-local 或 ISO），由客户端按本地时区解释 */
export const localDateTimeSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/, '时间格式应为 YYYY-MM-DDTHH:mm');

/** AI 返回的单个任务：尽量宽容，缺省值在 schema 内补齐 */
export const aiTaskSchema = z.object({
  time: z.string().min(1).max(20),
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
  reminderAt: z.string().max(40).nullable().optional(),
});

export const aiMetaSchema = z.object({
  mood: moodSchema,
  energy: z.number().int().min(0).max(100),
});

/** 模型必须输出的完整结构 */
export const aiOutputSchema = z.object({
  reply: z.string().min(1).max(2000),
  plan: z.array(aiTaskSchema).max(20).nullable().optional(),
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
  /** plan = 日常规划（默认）；review = 晚间复盘（基于当日数据总结，不产出计划） */
  mode: z.enum(['plan', 'review']).optional(),
});

export type ChatRequest = z.infer<typeof chatRequestSchema>;

/** 任务公共字段（不声明默认值，避免 PATCH 时把缺省字段一并覆盖） */
const taskFieldsSchema = z.object({
  title: z.string().trim().min(1, '任务名称不能为空').max(80),
  date: dateKeySchema,
  time: z.string().regex(/^\d{2}:\d{2}$/, '时间格式应为 HH:mm'),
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
