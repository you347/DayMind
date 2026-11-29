// app/types.ts
import type { RepeatRule } from '../lib/repeat';

export type ViewType = 'today' | 'calendar' | 'insights' | 'habits' | 'settings';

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
  source?: 'ai' | 'user' | 'seed';
  /** 重复规则；重复任务在创建时已展开为具体日期的独立条目 */
  repeatRule?: RepeatRule;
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
export type WeatherSummary =
  | {
      available: true;
      city: string;
      /** 数据来源，便于排查与展示 */
      source: 'open-meteo' | 'wttr.in';
      days: WeatherDay[];
      advice: string;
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

/** GET /api/state 返回的完整快照 */
export interface AppSnapshot {
  tasks: TaskData[];
  chatHistory: ChatMessage[];
  preferences: Preferences;
  energy: number;
  mood: Mood;
  account: Account;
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
