// app/types.ts
import type { RepeatRule } from '../lib/repeat';

export type ViewType = 'today' | 'calendar' | 'insights' | 'habits' | 'journal' | 'settings';

export type Mood = 'happy' | 'sad' | 'anxious' | 'tired' | 'focused' | 'peaceful';

export type TaskColor = 'blue' | 'purple' | 'slate';

export type TaskPriority = 'low' | 'medium' | 'high';

/** 习惯卡片的配色（比任务多两种暖色） */
export type HabitColor = 'blue' | 'purple' | 'green' | 'rose' | 'slate';

/** 任务子项（检查清单） */
export interface SubtaskData {
  id: string;
  taskId: string;
  title: string;
  completed: boolean;
  position: number;
}

export interface TaskData {
  id: string;
  /** 创建时间（ISO）；分段提醒以它为计时起点 */
  createdAt?: string;
  /** 本地日期 YYYY-MM-DD；旧数据可能缺失，按“今天”处理 */
  date: string;
  time: string;
  title: string;
  desc: string;
  color: TaskColor;
  icon: string;
  duration?: string;
  location?: string;
  completed: boolean;
  priority?: TaskPriority;
  estimatedMinutes?: number;
  reminderAt?: string | null;
  source?: 'ai' | 'user' | 'seed' | 'import' | 'template';
  /** 重复规则；重复任务在创建时已展开为具体日期的独立条目 */
  repeatRule?: RepeatRule;
  /** 固定时间（课程/会议）：一键重排时不移动 */
  fixed?: boolean;
  /** 归属目标 / 项目 */
  goalId?: string | null;
  subtasks?: SubtaskData[];
}

export interface TaskDraft {
  title: string;
  date: string;
  time: string;
  desc: string;
  priority: TaskPriority;
  estimatedMinutes?: number;
  duration?: string;
  location?: string;
  /** 本地时间字符串 YYYY-MM-DDTHH:mm，空表示不提醒 */
  reminderAt?: string | null;
  /** 新建任务时的重复规则（编辑已有任务不会改变规则） */
  repeatRule?: RepeatRule;
  /** 固定时间：新建时默认 true，AI / 模板 / 导入默认 false */
  fixed?: boolean;
  goalId?: string | null;
}

/** 用户偏好，持久化在本地 */
export interface Preferences {
  displayName: string;
  /** 0 = 温柔共情，100 = 理智分析 */
  tone: number;
  /** 详细模式：AI 给出更多任务与更具体的说明 */
  detailed: boolean;
  /** 提醒到点是否播放提示音 */
  reminderSound: boolean;
  /** 天气城市；空字符串表示使用服务端 WEATHER_CITY，未配置时默认北京 */
  city: string;
  /** 浏览器定位保存的纬度；null 表示未设置 */
  latitude: number | null;
  /** 浏览器定位保存的经度；null 表示未设置 */
  longitude: number | null;
  /** AI 产出计划时是否先预览再落库 */
  confirmBeforeApply: boolean;
}

/** 天气图标大类，由客户端映射成具体图标 */
export type WeatherKind = 'clear' | 'cloud' | 'rain' | 'snow' | 'fog' | 'storm';

/** 单日天气 */
export interface WeatherDay {
  /** 本地日期 YYYY-MM-DD（按城市时区） */
  date: string;
  kind: WeatherKind;
  condition: string;
  temperatureMin: number;
  temperatureMax: number;
  /** 降水概率（0-100） */
  precipitationProbability: number;
}

/** GET /api/weather 的返回；天气不可用时不可用字段为 false，前端静默隐藏 */
/** 实时天气（数据源未返回实况时整体为 null） */
export interface WeatherCurrent {
  /** 当前气温（℃） */
  temperature: number;
  /** 体感温度（℃） */
  feelsLike: number;
  kind: WeatherKind;
  condition: string;
  /** 当前是否为白天 */
  isDay: boolean;
  /** 相对湿度（0-100）；数据源未提供时为 null */
  humidity: number | null;
  /** 风速（km/h）；数据源未提供时为 null */
  windSpeed: number | null;
}

export type WeatherSummary =
  | {
      available: true;
      city: string;
      /** 数据来源，便于排查与展示 */
      source: 'open-meteo' | 'wttr.in';
      days: WeatherDay[];
      advice: string;
      /** 当前实况；预报可用但实况缺失时为 null，界面需自行降级 */
      current: WeatherCurrent | null;
      fetchedAt: string;
    }
  | {
      available: false;
      city: string;
      reason: string;
    };

export interface ChatMessage {
  role: 'user' | 'ai';
  content: string;
  time?: string;
  showTasks?: boolean;
}

/** 确认卡片里单条改动的人类可读摘要 */
export interface ChatPendingOp {
  type: string;
  /** 如「把「周报」改到 15:00」 */
  summary: string;
  kind: 'create' | 'update' | 'delete' | 'check';
}

/** 服务端暂存、等待用户确认的一次改动（confirm=always 时返回） */
export interface ChatPending {
  previewId: string;
  /** 整日重排计划；只有 plan 模式会有 */
  plan: TaskData[] | null;
  ops: ChatPendingOp[];
  habits: { name: string; icon: string; color: string }[];
  /** 过期时间（ISO）；前端据此提示「预览已过期」 */
  expiresAt: string;
}

/** /api/chat 成功时的数据结构 */
export interface ChatReply {
  reply: string;
  plan: TaskData[] | null;
  /** 本次由 AI 新建的习惯（已落库，同名已存在的会去重跳过） */
  habitsCreated: { id: string; name: string; icon: string; color: string }[];
  /** AI 操作指令执行结果；ok + failed > 0 表示动过数据，前端需要刷新 */
  opsApplied: { ok: number; failed: number };
  /** 本轮被删除的任务；token 可在 10 分钟内调用 /api/tasks/restore 撤销 */
  deletedTasks: { token: string; title: string }[];
  meta: { mood: Mood; energy: number } | null;
  planApplied: boolean;
  /** confirm=always 且有待执行内容时返回；此时数据尚未落库 */
  pending?: ChatPending | null;
}

/** 当前登录账号的公开信息（不含任何凭据） */
export interface Account {
  id: string;
  /** 登录账号（小写） */
  username: string;
  email: string;
  /** 邮箱是否已通过验证码验证 */
  emailVerified: boolean;
}

export type NotificationLevel = 'info' | 'success' | 'warning';

/** 灵动岛通知；与日历任务分离，不参与排程与完成统计 */
export interface NotificationData {
  id: string;
  title: string;
  body: string;
  level: NotificationLevel;
  createdAt: string;
  expiresAt: string | null;
}

/** GET /api/state 返回的完整快照 */
export interface AppSnapshot {
  tasks: TaskData[];
  notifications: NotificationData[];
  chatHistory: ChatMessage[];
  preferences: Preferences;
  energy: number;
  mood: Mood;
  account: Account;
  /** 本次快照任务窗口；window=all 时为 null 表示全量 */
  taskWindow?: { from: string | null; to: string | null } | null;
}

/** 进行中的番茄专注（仅存在于当前会话，不持久化） */
export interface FocusSession {
  taskId: string;
  title: string;
  /** 结束时间戳（毫秒） */
  endsAt: number;
  durationMs: number;
}

/** 已落库的专注会话记录（服务端返回） */
export interface FocusSessionRecord {
  id: string;
  taskId: string;
  /** 开始时间 ISO 字符串 */
  startedAt: string;
  /** 实际专注时长（毫秒） */
  durationMs: number;
  /** 是否自然完成（false = 中途停止） */
  completed: boolean;
}

/** 心情/能量历史记录（服务端返回，用于趋势） */
export interface MoodLogRecord {
  mood: string;
  energy: number;
  createdAt: string;
}

/** 习惯（含最近打卡日期列表，用于连续天数与小格子） */
export interface HabitData {
  id: string;
  name: string;
  /** lucide 图标名，由客户端映射为组件 */
  icon: string;
  color: HabitColor;
  createdAt: string;
  /** 最近约 90 天的打卡日期（YYYY-MM-DD，升序） */
  checks: string[];
}

// ───────────────────────────── V3 ─────────────────────────────

/** 模型服务配置（Key 只回末四位，永不回原值） */
export interface AiProviderData {
  id: string;
  name: string;
  kind: 'local' | 'cloud';
  baseUrl: string;
  model: string;
  isDefault: boolean;
  /** 形如 ••••abcd；没有 Key 时为空字符串 */
  apiKeyHint: string;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
  createdAt: string;
}

/** 每日日记：一天一条，可反复编辑 */
export interface JournalEntryData {
  date: string;
  content: string;
  mood: Mood | null;
  energy: number | null;
  updatedAt: string;
}

/** 命令面板全局搜索的一条日记结果：只带命中片段，不带全文 */
export interface JournalSearchHit {
  date: string;
  mood: Mood | null;
  /** 命中位置附近的一段正文 */
  snippet: string;
}

/** 命令面板全局搜索的结果：任务、习惯、日记、目标各最多若干条 */
export interface SearchResult {
  tasks: Pick<TaskData, 'id' | 'title' | 'date' | 'time' | 'completed'>[];
  habits: Pick<HabitData, 'id' | 'name' | 'color'>[];
  journal: JournalSearchHit[];
  goals: Pick<GoalData, 'id' | 'title' | 'status'>[];
}

export type GoalStatus = 'active' | 'done' | 'archived';

/** 长期目标 / 项目 */
export interface GoalData {
  id: string;
  title: string;
  desc: string;
  color: HabitColor;
  targetDate: string | null;
  status: GoalStatus;
  createdAt: string;
  /** 列表页统计；服务端聚合后返回 */
  taskCount?: number;
  completedCount?: number;
}

/** 同日任务时间重叠 */
export interface TaskConflict {
  a: string;
  b: string;
  overlapMinutes: number;
  /** 重叠起始时间 HH:mm */
  at: string;
}

/** 一次断点重排的结果 */
export interface RescheduleResult {
  moved: { id: string; title: string; from: string; to: string }[];
  overflow: { id: string; title: string; toDate: string }[];
  reasons: string[];
}
