import type { HabitData, NotificationData, TaskData } from '../types';

/** 灵动岛四态（与视觉规格一一对应，禁止在组件里另写尺寸） */
export type IslandState = 'idle' | 'hover' | 'expanded' | 'panel';

/** 由小到大排列的状态阶梯 */
export const ISLAND_LADDER: readonly IslandState[] = ['idle', 'hover', 'expanded', 'panel'];

export interface IslandStateMeta {
  width: number;
  height: number;
  /** 悬停进入延时（ms） */
  enterDelay: number;
  /** 鼠标离开回落延时（ms） */
  leaveDelay: number;
}

/**
 * 唯一数据源：渲染层按这张表取尺寸与延时。
 * 改动尺寸时必须同步 desktop/main.js 的 STATE_TABLE（桌面窗口 = 这里的尺寸 + 四周留白）。
 *
 * 四态共用同一条顶栏（时钟、进行中的事项、天气），高度按「顶栏 + 向下展开的内容」累加：
 * idle 只有顶栏；hover 多一行日期与进度；expanded 多一块可操作的事项卡与接下来的任务。
 */
export const ISLAND_STATES: Record<IslandState, IslandStateMeta> = {
  idle: { width: 420, height: 48, enterDelay: 120, leaveDelay: 0 },
  hover: { width: 620, height: 84, enterDelay: 120, leaveDelay: 220 },
  expanded: { width: 880, height: 184, enterDelay: 0, leaveDelay: 320 },
  // 面板为三栏：任务 / 习惯与专注 / 时钟、天气与明日
  panel: { width: 940, height: 440, enterDelay: 0, leaveDelay: 320 },
};

/** Esc / 点击外部时的逐级回退：panel → expanded → hover → idle */
export function escapeTarget(state: IslandState): IslandState {
  if (state === 'panel') return 'expanded';
  if (state === 'expanded') return 'hover';
  return 'idle';
}

/** "HH:mm" → 当天分钟数；非法值返回 NaN */
/** "HH:mm"（withSeconds 时为 "HH:mm:ss"），24 小时制 */
export function formatClock(date: Date, withSeconds = false): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const hourMinute = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return withSeconds ? `${hourMinute}:${pad(date.getSeconds())}` : hourMinute;
}

/**
 * 距离下一整分的毫秒数。时钟按它定时，每分钟只在整分时刷新一次；
 * 多留 40ms 是因为定时器偶尔略早触发，不留余量会停在上一分钟。
 */
export function msToNextMinute(date: Date): number {
  return 60_000 - date.getSeconds() * 1000 - date.getMilliseconds() + 40;
}

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** "12月15日 周二"；手工拼接，不依赖运行环境的日期格式化结果 */
export function formatDateLabel(date: Date): string {
  return `${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAY_NAMES[date.getDay()]}`;
}

/** 气温文案：-8.4 → "-8°"，12.6 → "13°" */
export function formatTemperature(value: number): string {
  return `${Math.round(value)}°`;
}

/** 按时刻给出问候语：5 点前与 23 点后都算深夜 */
export function greetingForHour(hour: number): string {
  if (hour < 5) return '夜深了';
  if (hour < 9) return '早上好';
  if (hour < 12) return '上午好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  if (hour < 23) return '晚上好';
  return '夜深了';
}

export function timeToMinutes(time: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match) return Number.NaN;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

export function todayTasksOf(tasks: TaskData[], today: string): TaskData[] {
  return tasks
    .filter((task) => (task.date || today) === today)
    .slice()
    .sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time));
}

/** 下一个待办：未完成且开始时间不早于当前时刻 */
export function findNextTask(tasks: TaskData[], nowMinutes: number): TaskData | null {
  return (
    tasks.find((task) => !task.completed && timeToMinutes(task.time) >= nowMinutes) ?? null
  );
}

/** 已经开始但未完成的任务（用于「还有 N 项待完成」） */
export function countPending(tasks: TaskData[]): number {
  return tasks.filter((task) => !task.completed).length;
}

export interface TaskProgress {
  done: number;
  total: number;
  percent: number;
}

export function taskProgress(tasks: TaskData[]): TaskProgress {
  const total = tasks.length;
  const done = tasks.filter((task) => task.completed).length;
  return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
}

/** 倒计时文案：不早于现在的时间差（分钟） */
export function formatCountdown(diffMinutes: number): string {
  if (diffMinutes <= 0) return '现在';
  if (diffMinutes < 60) return `${diffMinutes} 分钟后`;
  const hours = Math.floor(diffMinutes / 60);
  const minutes = diffMinutes % 60;
  return minutes === 0 ? `${hours} 小时后` : `${hours} 小时 ${minutes} 分后`;
}

/** 岛上「正在进行的事项」的类型 */
export type IslandActivityKind =
  | 'notification'
  | 'focus'
  | 'due'
  | 'next'
  | 'pending'
  | 'done'
  | 'empty';

/** 需要用颜色强调的事项；没有时岛上只有黑白，颜色才显得有意义 */
export type IslandTone = 'alert' | 'focus' | 'done';

export interface IslandActivity {
  kind: IslandActivityKind;
  /** 主文案 */
  title: string;
  /** 副文案：剩余时间、倒计时或完成进度 */
  meta: string;
  tone: IslandTone | null;
  /** 对应的任务；「完成」「开始专注」作用于此 */
  taskId: string | null;
}

export interface IslandActivityInput {
  notification: NotificationData | null;
  /** 专注进行中时的任务与剩余时间文案 */
  focus: { taskId: string | null; title: string; clock: string } | null;
  /** 到点需要提醒的任务 */
  dueTask: TaskData | null;
  nextTask: TaskData | null;
  /** 距下一项任务开始的倒计时文案 */
  countdown: string;
  /** 今日未完成的任务数（没有下一项待开始的任务时使用） */
  pending: number;
  progress: TaskProgress;
}

/**
 * 决定岛上此刻最值得看的一件事，按紧迫程度排序：
 * 未读提醒 → 专注倒计时 → 到点的任务 → 下一项任务 → 待完成数量 → 全部完成 → 还没有安排。
 * 待机胶囊中间的那一位、展开后的事项卡和外壳描边的颜色都来自它。
 */
export function activityFor(input: IslandActivityInput): IslandActivity {
  const { notification, focus, dueTask, nextTask, countdown, pending, progress } = input;
  if (notification) {
    return { kind: 'notification', title: notification.title, meta: 'DayMind 提醒', tone: 'alert', taskId: null };
  }
  if (focus) {
    return { kind: 'focus', title: focus.title, meta: focus.clock, tone: 'focus', taskId: focus.taskId };
  }
  if (dueTask) {
    return { kind: 'due', title: dueTask.title, meta: '到点了', tone: 'alert', taskId: dueTask.id };
  }
  if (nextTask) {
    return { kind: 'next', title: nextTask.title, meta: countdown, tone: null, taskId: nextTask.id };
  }
  if (pending > 0) {
    return {
      kind: 'pending',
      title: `还有 ${pending} 项待完成`,
      meta: `${progress.done}/${progress.total} 已完成`,
      tone: null,
      taskId: null,
    };
  }
  if (progress.total > 0) {
    return { kind: 'done', title: '今天全部完成', meta: `${progress.total} 项任务`, tone: 'done', taskId: null };
  }
  return { kind: 'empty', title: '今天还没有安排', meta: '点击添加', tone: null, taskId: null };
}

export function isHabitChecked(habit: HabitData, date: string): boolean {
  return habit.checks.includes(date);
}

/** 最近 n 天（含今天），从旧到新 */
export function recentKeys(today: string, n: number): string[] {
  const [year, month, day] = today.split('-').map(Number);
  return Array.from({ length: n }, (_, index) => {
    const date = new Date(year, month - 1, day);
    date.setDate(date.getDate() - (n - 1 - index));
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  });
}

/** 快速添加任务的默认时间：下一个整/半点；临近午夜时退化为 5 分钟后 */
export function nextSlotTime(now: Date): string {
  const total = minutesOfDay(now);
  const next = Math.ceil((total + 5) / 30) * 30;
  const capped = next >= 24 * 60 ? Math.min(total + 5, 23 * 60 + 59) : next;
  return `${String(Math.floor(capped / 60)).padStart(2, '0')}:${String(capped % 60).padStart(2, '0')}`;
}

/** 提醒是否需要在岛上高亮：到点前 1 分钟 ~ 到点后 2 分钟 */
export function isDueSoon(reminderAt: string | null | undefined, now: Date): boolean {
  if (!reminderAt) return false;
  const moment = new Date(reminderAt);
  if (Number.isNaN(moment.getTime())) return false;
  const diff = moment.getTime() - now.getTime();
  return diff <= 60_000 && diff >= -120_000;
}

export interface WeekBar {
  key: string;
  /** 周一/二/… 单字标签 */
  label: string;
  percent: number;
  done: number;
  total: number;
}

/** 近 n 天的完成度微图数据（只统计有任务的日期） */
export function weekCompletion(tasks: TaskData[], keys: string[]): WeekBar[] {
  const labels = ['日', '一', '二', '三', '四', '五', '六'];
  return keys.map((key) => {
    const dayTasks = tasks.filter((task) => (task.date || '') === key);
    const done = dayTasks.filter((task) => task.completed).length;
    const [year, month, day] = key.split('-').map(Number);
    const label = labels[new Date(year, month - 1, day).getDay()];
    return {
      key,
      label,
      done,
      total: dayTasks.length,
      percent: dayTasks.length === 0 ? 0 : Math.round((done / dayTasks.length) * 100),
    };
  });
}
