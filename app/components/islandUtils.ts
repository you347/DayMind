import type { HabitData, TaskData } from '../types';

/** 灵动岛四态（与视觉规格一一对应，禁止在组件里另写尺寸） */
export type IslandState = 'idle' | 'hover' | 'expanded' | 'panel';

export interface IslandStateMeta {
  width: number;
  height: number;
  /** 悬停进入延时（ms） */
  enterDelay: number;
  /** 鼠标离开回落延时（ms） */
  leaveDelay: number;
}

/** 唯一数据源：渲染层按这张表取尺寸与延时 */
export const ISLAND_STATES: Record<IslandState, IslandStateMeta> = {
  idle: { width: 260, height: 42, enterDelay: 0, leaveDelay: 0 },
  hover: { width: 500, height: 60, enterDelay: 120, leaveDelay: 220 },
  expanded: { width: 860, height: 150, enterDelay: 0, leaveDelay: 320 },
  panel: { width: 860, height: 400, enterDelay: 0, leaveDelay: 320 },
};

/** Esc / 点击外部时的逐级回退：panel → expanded → hover → idle */
export function escapeTarget(state: IslandState): IslandState {
  if (state === 'panel') return 'expanded';
  if (state === 'expanded') return 'hover';
  return 'idle';
}

/** "HH:mm" → 当天分钟数；非法值返回 NaN */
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
