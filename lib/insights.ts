// lib/insights.ts —— 数据洞察的纯计算模块（无 React、无副作用）
import type { FocusSessionRecord, HabitData } from '../app/types';
import { toDateKey } from './date';

const DAY_MS = 86_400_000;

/** 热力图单日强度：0 = 无专注，4 = 最强 */
export type FocusHeatLevel = 0 | 1 | 2 | 3 | 4;

export interface FocusHeatDay {
  /** 本地日期 YYYY-MM-DD */
  date: string;
  /** 当日专注分钟数（四舍五入） */
  minutes: number;
  level: FocusHeatLevel;
}

/** 以某个基准时刻偏移天数得到本地日期键，避免依赖当前真实时钟 */
function dateKeyAround(baseTs: number, offsetDays: number): string {
  return toDateKey(new Date(baseTs + offsetDays * DAY_MS));
}

/** 按分钟数换算热力等级，阈值固定，保证不同窗口配色稳定 */
function heatLevelOf(minutes: number): FocusHeatLevel {
  if (minutes <= 0) return 0;
  if (minutes <= 30) return 1;
  if (minutes <= 60) return 2;
  if (minutes <= 120) return 3;
  return 4;
}

/**
 * 构建按天的专注热力图：默认最近 12 周（84 天），从旧到新。
 * 数据来自已落库的番茄专注会话（含中途停止的投入）。
 */
export function buildFocusHeatmap(
  sessions: FocusSessionRecord[],
  weeks = 12,
  nowTs: number = Date.now(),
): FocusHeatDay[] {
  const totalDays = Math.max(1, weeks * 7);
  const minutesByDay = new Map<string, number>();
  for (const session of sessions) {
    const key = toDateKey(new Date(session.startedAt));
    minutesByDay.set(key, (minutesByDay.get(key) ?? 0) + session.durationMs / 60_000);
  }
  return Array.from({ length: totalDays }, (_, index) => {
    const date = dateKeyAround(nowTs, index - (totalDays - 1));
    const minutes = Math.round(minutesByDay.get(date) ?? 0);
    return { date, minutes, level: heatLevelOf(minutes) };
  });
}

/**
 * 近 N 天按小时聚合的专注分钟数，返回长度 24 的数组（下标即本地小时）。
 * 仅统计窗口内的会话。
 */
export function buildHourlyFocus(
  sessions: FocusSessionRecord[],
  days = 28,
  nowTs: number = Date.now(),
): number[] {
  const windowStart = nowTs - Math.max(1, days) * DAY_MS;
  const buckets = new Array<number>(24).fill(0);
  for (const session of sessions) {
    const startedAt = new Date(session.startedAt);
    if (startedAt.getTime() < windowStart) continue;
    buckets[startedAt.getHours()] += session.durationMs / 60_000;
  }
  return buckets.map((value) => Math.round(value));
}

/**
 * 单个习惯近 N 天的完成率（0-100）。
 * 分母为该窗口天数；习惯创建时间晚于窗口起点时只统计创建后的天数，避免新习惯被严重低估。
 */
export function calcHabitRate(habit: HabitData, days = 30, nowTs: number = Date.now()): number {
  const windowSize = Math.max(1, days);
  const checked = new Set(habit.checks);
  const windowKeys = Array.from({ length: windowSize }, (_, index) =>
    dateKeyAround(nowTs, index - (windowSize - 1)),
  );

  let denominator = windowSize;
  const createdAt = new Date(habit.createdAt).getTime();
  if (Number.isFinite(createdAt) && createdAt > nowTs - windowSize * DAY_MS) {
    const createdKey = toDateKey(new Date(createdAt));
    const createdIndex = windowKeys.indexOf(createdKey);
    if (createdIndex >= 0) denominator = windowSize - createdIndex;
  }

  const hits = windowKeys.filter((key) => checked.has(key)).length;
  return Math.round((hits / denominator) * 100);
}