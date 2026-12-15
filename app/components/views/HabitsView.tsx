'use client';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Apple,
  Bike,
  BookOpen,
  Droplets,
  Dumbbell,
  Flame,
  Moon,
  PenLine,
  Pill,
  Plus,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/motion/button/base';
import { confetti } from '@/components/motion/confetti';
import { Input } from '@/components/motion/input';
import { NumberTicker } from '@/components/motion/number-ticker';
import { TaskCheck } from '@/components/motion/task-check';
import { createHabit, deleteHabit, fetchHabits, toggleHabitCheck } from '../../../lib/api';
import { toDateKey, weekdayLabel } from '../../../lib/date';
import { HabitColor, HabitData } from '../../types';

const HABIT_ICONS: { name: string; node: React.ReactNode }[] = [
  { name: 'Droplets', node: <Droplets size={18} /> },
  { name: 'BookOpen', node: <BookOpen size={18} /> },
  { name: 'Dumbbell', node: <Dumbbell size={18} /> },
  { name: 'Moon', node: <Moon size={18} /> },
  { name: 'Pill', node: <Pill size={18} /> },
  { name: 'PenLine', node: <PenLine size={18} /> },
  { name: 'Apple', node: <Apple size={18} /> },
  { name: 'Bike', node: <Bike size={18} /> },
];

const ICON_MAP: Record<string, React.ReactNode> = Object.fromEntries(
  HABIT_ICONS.map((item) => [item.name, item.node]),
);

const COLOR_STYLES: Record<HabitColor, { bubble: string; dot: string; outline: string }> = {
  blue: { bubble: 'bg-[var(--accent-soft)] text-[var(--accent)]', dot: 'bg-[var(--accent)]', outline: 'border-[var(--accent-soft)] text-[var(--accent)]' },
  purple: { bubble: 'bg-[var(--purple-soft)] text-[var(--purple)]', dot: 'bg-[var(--purple)]', outline: 'border-[var(--purple-soft)] text-[var(--purple)]' },
  green: { bubble: 'bg-[var(--success-soft)] text-[var(--success)]', dot: 'bg-[var(--success)]', outline: 'border-[var(--success-soft)] text-[var(--success)]' },
  rose: { bubble: 'bg-[var(--danger-soft)] text-[var(--danger)]', dot: 'bg-[var(--danger)]', outline: 'border-[var(--danger-soft)] text-[var(--danger)]' },
  slate: { bubble: 'bg-slate-100 text-slate-500', dot: 'bg-slate-400', outline: 'border-slate-200 text-slate-500' },
};

const HABIT_COLORS: HabitColor[] = ['blue', 'purple', 'green', 'rose', 'slate'];

/**
 * 习惯色对应的主题色变量。
 * beUI 勾选框通过 --primary 取填充色，把变量写在勾选框外层即可跟随习惯颜色；
 * slate 没有对应的主题变量，直接给固定色值。
 */
const CHECK_COLOR: Record<HabitColor, string> = {
  blue: 'var(--accent)',
  purple: 'var(--purple)',
  green: 'var(--success)',
  rose: 'var(--danger)',
  slate: '#94a3b8',
};

function checkColorStyle(color: HabitColor): React.CSSProperties {
  return {
    '--primary': CHECK_COLOR[color] ?? CHECK_COLOR.blue,
    '--primary-foreground': 'var(--on-color-fill)',
  } as React.CSSProperties;
}

const DAY_MS = 86_400_000;

/** 统计卡：标签加一个会滚动的数字 */
function StatTile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[20px] border border-white/80 bg-white/60 px-4 py-3 shadow-sm backdrop-blur-2xl">
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
      <p className="mt-1 flex items-baseline text-2xl font-extrabold tabular-nums text-slate-700">{children}</p>
    </div>
  );
}

/** 以给定时间戳为基准计算本地日期键（offsetDays 负数为过去） */
function dateKeyAround(ts: number, offsetDays: number): string {
  return toDateKey(new Date(ts + offsetDays * 86_400_000));
}

/** 连续打卡天数：今天已打卡从今天数，否则从昨天数 */
function streakOf(checks: string[], nowTs: number): number {
  const set = new Set(checks);
  const today = dateKeyAround(nowTs, 0);
  let offset = set.has(today) ? 0 : -1;
  let streak = 0;
  while (set.has(dateKeyAround(nowTs, offset))) {
    streak += 1;
    offset -= 1;
  }
  return streak;
}

export default function HabitsView() {
  const [habits, setHabits] = useState<HabitData[]>([]);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('Droplets');
  const [color, setColor] = useState<HabitColor>('blue');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 以页面加载时刻为打卡窗口基准，避免渲染期间调用 Date.now */
  const [nowTs] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    fetchHabits()
      .then((rows) => {
        if (alive) setHabits(rows);
      })
      .catch((error) => console.error('[habits] load failed', error));
    return () => {
      alive = false;
    };
  }, []);

  const today = dateKeyAround(nowTs, 0);
  const last14Days = useMemo(
    () => Array.from({ length: 14 }, (_, index) => dateKeyAround(nowTs, index - 13)),
    [nowTs],
  );
  const checkedTodayCount = habits.filter((habit) => habit.checks.includes(today)).length;

  /** 近 14 天完成率只统计习惯创建之后的日子；最长连续按全部打卡历史计算 */
  const stats = useMemo(() => {
    let checked = 0;
    let eligible = 0;
    let longest = 0;
    for (const habit of habits) {
      const set = new Set(habit.checks);
      const createdKey = toDateKey(new Date(habit.createdAt));
      for (const key of last14Days) {
        if (key < createdKey) continue;
        eligible += 1;
        if (set.has(key)) checked += 1;
      }
      const first = habit.checks[0];
      if (!first) continue;
      const start = new Date(`${first}T00:00:00`).getTime();
      let run = 0;
      for (let offset = 0; ; offset += 1) {
        const key = toDateKey(new Date(start + offset * DAY_MS));
        if (key > today) break;
        run = set.has(key) ? run + 1 : 0;
        if (run > longest) longest = run;
      }
    }
    return {
      checkedToday: habits.filter((habit) => habit.checks.includes(today)).length,
      rate: eligible ? Math.round((checked / eligible) * 100) : 0,
      longest,
    };
  }, [habits, last14Days, today]);

  const handleAdd = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('请填写习惯名称');
      return;
    }
    setError(null);
    setAdding(true);
    try {
      const created = await createHabit({ name: trimmed, icon, color });
      setHabits((list) => [...list, created]);
      setName('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '创建习惯失败，请稍后重试');
    } finally {
      setAdding(false);
    }
  };

  const handleToggle = async (habit: HabitData, date: string) => {
    const checked = habit.checks.includes(date);
    const previous = habits;
    const next = habits.map((item) =>
      item.id === habit.id
        ? {
            ...item,
            checks: checked
              ? item.checks.filter((key) => key !== date)
              : [...item.checks, date].sort(),
          }
        : item,
    );
    setHabits(next);
    try {
      // 传目标状态而不是 toggle，网络重试或重复点击不会来回翻转
      await toggleHabitCheck(habit.id, date, !checked);
      // 当天的习惯全部打卡完成时，从刚勾选的位置撒一把礼花
      const allDoneToday = next.length > 0 && next.every((item) => item.checks.includes(today));
      if (!checked && date === today && allDoneToday) {
        void confetti({ origin: document.activeElement ?? undefined, count: 70, power: 1.1 });
      }
    } catch (cause) {
      setHabits(previous);
      console.error('[habits] toggle failed', cause);
    }
  };

  const handleDelete = async (habit: HabitData) => {
    if (!window.confirm(`确定删除习惯「${habit.name}」吗？打卡历史也会一并删除。`)) return;
    const previous = habits;
    setHabits((list) => list.filter((item) => item.id !== habit.id));
    try {
      await deleteHabit(habit.id);
    } catch (cause) {
      setHabits(previous);
      console.error('[habits] delete failed', cause);
    }
  };

  return (
    <div className="flex-1 p-4 md:p-8 space-y-4 md:space-y-8 max-md:overflow-x-clip animate-in fade-in slide-in-from-bottom-4 duration-700">
      <header className="flex justify-between items-end flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-[var(--ink-strong)]">习惯打卡</h2>
          <p className="text-slate-500 text-sm mt-1">每天勾一下，让好习惯慢慢长出来 🌱</p>
        </div>
        {habits.length > 0 && (
          <span className="text-sm font-bold text-blue-600 bg-blue-50 px-4 py-2 rounded-full">
            今日 {checkedTodayCount} / {habits.length}
          </span>
        )}
      </header>

      <div className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[28px] p-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2 mb-4">
          {HABIT_ICONS.map((item) => (
            <button
              key={item.name}
              type="button"
              aria-label={`图标 ${item.name}`}
              onClick={() => setIcon(item.name)}
              className={`p-2 rounded-xl transition-colors max-md:w-11 max-md:h-11 max-md:flex max-md:items-center max-md:justify-center ${
                icon === item.name ? 'bg-blue-100 text-blue-600' : 'bg-slate-50 text-slate-400 hover:bg-slate-100'
              }`}
            >
              {item.node}
            </button>
          ))}
          <div className="flex items-center gap-1.5 ml-2 max-md:ml-0 max-md:w-full">
            {HABIT_COLORS.map((item) => (
              <button
                key={item}
                type="button"
                aria-label={`颜色 ${item}`}
                onClick={() => setColor(item)}
                className={`w-6 h-6 max-md:w-11 max-md:h-11 rounded-full ${COLOR_STYLES[item].dot} transition-transform ${
                  color === item ? 'ring-2 ring-offset-2 ring-slate-300 scale-110' : 'opacity-70'
                }`}
              />
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <Input
            value={name}
            onChange={(value) => {
              setName(value);
              if (error) setError(null);
            }}
            onKeyDown={(event) =>
              event.key === 'Enter' && !event.nativeEvent.isComposing && void handleAdd()
            }
            maxLength={30}
            placeholder="想养成什么习惯？例如：每天散步 15 分钟"
            aria-label="习惯名称"
            error={error ?? false}
            leftIcon={<Plus size={16} />}
            className="min-w-0 flex-1"
            classNames={{
              field: 'h-11 rounded-xl md:h-10',
              input: 'text-base md:text-sm',
            }}
          />
          <Button
            type="button"
            onClick={() => void handleAdd()}
            disabled={adding || !name.trim()}
            className="max-md:h-11 max-md:w-full"
          >
            <Plus size={15} /> 添加习惯
          </Button>
        </div>
      </div>

      {habits.length > 0 && (
        <div className="grid grid-cols-3 gap-3 max-md:gap-2">
          <StatTile label="今日打卡">
            <NumberTicker value={stats.checkedToday} />
            <span className="mx-1 text-base font-bold text-slate-400">/ {habits.length}</span>
          </StatTile>
          <StatTile label="近 14 天完成率">
            <NumberTicker value={stats.rate} />
            <span className="text-base font-bold text-slate-400">%</span>
          </StatTile>
          <StatTile label="最长连续">
            <NumberTicker value={stats.longest} />
            <span className="text-base font-bold text-slate-400">天</span>
          </StatTile>
        </div>
      )}

      {habits.length === 0 ? (
        <p className="text-sm text-slate-400 px-1 py-6 text-center">
          还没有习惯，先从上面添加一个吧。
        </p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {habits.map((habit) => {
            const styles = COLOR_STYLES[habit.color] ?? COLOR_STYLES.blue;
            const streak = streakOf(habit.checks, nowTs);
            const checkedToday = habit.checks.includes(today);
            return (
              <div
                key={habit.id}
                className="bg-white/70 backdrop-blur-xl border border-white rounded-[24px] p-5 max-md:p-3 shadow-sm flex flex-col gap-3 max-md:gap-1 hover:shadow-md transition-shadow group"
              >
                <div className="flex w-full items-center gap-4 max-md:gap-2">
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${styles.bubble}`}>
                    {ICON_MAP[habit.icon] ?? <Droplets size={20} />}
                  </div>
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <h4 className="min-w-0 truncate text-[15px] font-bold text-slate-700">{habit.name}</h4>
                    {streak > 0 && (
                      <span className="shrink-0 flex items-center gap-1 text-[10px] font-bold text-amber-500 bg-amber-50 px-2 py-0.5 rounded-full">
                        <Flame size={11} /> 连续
                        <NumberTicker value={streak} className="text-[11px]" />天
                      </span>
                    )}
                  </div>
                  {/* 今天的打卡：勾选框本体只有 20px，用内边距把触控区域补到 44px，负外边距抵消 */}
                  <span className="shrink-0" style={checkColorStyle(habit.color)}>
                    <TaskCheck
                      checked={checkedToday}
                      aria-label={checkedToday ? `取消打卡：${habit.name}` : `打卡：${habit.name}`}
                      onCheckedChange={() => void handleToggle(habit, today)}
                      className="-m-3 p-3"
                    />
                  </span>
                  <button
                    type="button"
                    aria-label={`删除习惯：${habit.name}`}
                    onClick={() => void handleDelete(habit)}
                    className="p-2 rounded-xl text-slate-200 hover:text-rose-500 hover:bg-rose-50 focus-visible:text-rose-500 transition-colors flex items-center justify-center max-md:w-11 max-md:h-11 max-md:text-slate-400 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 md:focus-visible:opacity-100 shrink-0"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>

                {/*
                  近 14 天单独占一行并铺满卡片宽度：14 个方块约 280px，挤在标题旁边的窄列里会溢出到相邻卡片。
                  手机上每个方块保持 44px 触控尺寸，整行横向滚动（左右贴到卡片边缘，露出被截断的方块提示可滚动）。
                */}
                <div className="max-md:-mx-3 max-md:overflow-x-auto max-md:px-3 max-md:pb-1">
                  <div className="flex items-center md:flex-1 md:justify-between">
                    {last14Days.map((key) => {
                      const checked = habit.checks.includes(key);
                      return (
                        <button
                          key={key}
                          type="button"
                          aria-label={`${key} ${weekdayLabel(key)}打卡${checked ? '（已打卡，点击取消）' : '（未打卡，点击补记）'}`}
                          onClick={() => void handleToggle(habit, key)}
                          className="flex shrink-0 flex-col items-center gap-1 rounded-xl transition-transform active:scale-90 max-md:w-11 max-md:h-11 max-md:justify-center md:hover:scale-110"
                        >
                          <span
                            className={`block rounded-[5px] max-md:w-4 max-md:h-4 md:w-3.5 md:h-3.5 ${
                              checked ? styles.dot : 'bg-[var(--line)] md:hover:bg-[var(--ink-muted)]'
                            } ${key === today ? 'ring-1 ring-blue-300 ring-offset-1' : ''}`}
                          />
                          <span
                            className={`hidden text-[10px] md:block ${checked ? 'text-slate-500' : 'text-slate-400'}`}
                          >
                            {weekdayLabel(key).slice(-1)}
                          </span>
                        </button>
                      );
                    })}
                    <span className="ml-2 shrink-0 text-[10px] font-bold text-slate-400 max-md:hidden">近 14 天</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
