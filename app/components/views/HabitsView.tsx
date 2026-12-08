'use client';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Apple,
  Bike,
  BookOpen,
  Check,
  CheckCircle2,
  Droplets,
  Dumbbell,
  Flame,
  Moon,
  PenLine,
  Pill,
  Plus,
  Trash2,
} from 'lucide-react';
import { createHabit, deleteHabit, fetchHabits, toggleHabitCheck } from '../../../lib/api';
import { toDateKey } from '../../../lib/date';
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
    setHabits((list) =>
      list.map((item) =>
        item.id === habit.id
          ? {
              ...item,
              checks: checked
                ? item.checks.filter((key) => key !== date)
                : [...item.checks, date].sort(),
            }
          : item,
      ),
    );
    try {
      // 传目标状态而不是 toggle，网络重试或重复点击不会来回翻转
      await toggleHabitCheck(habit.id, date, !checked);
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
    <div className="flex-1 p-8 space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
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
        <div className="flex items-center gap-2 mb-4">
          {HABIT_ICONS.map((item) => (
            <button
              key={item.name}
              type="button"
              aria-label={`图标 ${item.name}`}
              onClick={() => setIcon(item.name)}
              className={`p-2 rounded-xl transition-colors ${
                icon === item.name ? 'bg-blue-100 text-blue-600' : 'bg-slate-50 text-slate-400 hover:bg-slate-100'
              }`}
            >
              {item.node}
            </button>
          ))}
          <div className="flex items-center gap-1.5 ml-2">
            {HABIT_COLORS.map((item) => (
              <button
                key={item}
                type="button"
                aria-label={`颜色 ${item}`}
                onClick={() => setColor(item)}
                className={`w-6 h-6 rounded-full ${COLOR_STYLES[item].dot} transition-transform ${
                  color === item ? 'ring-2 ring-offset-2 ring-slate-300 scale-110' : 'opacity-70'
                }`}
              />
            ))}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && !event.nativeEvent.isComposing && void handleAdd()}
            maxLength={30}
            placeholder="想养成什么习惯？例如：每天散步 15 分钟"
            aria-label="习惯名称"
            className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-50 transition-colors"
          />
          <button
            type="button"
            onClick={() => void handleAdd()}
            disabled={adding || !name.trim()}
            className="flex items-center gap-1.5 bg-blue-600 text-[var(--on-accent)] text-xs font-bold px-5 py-2.5 rounded-xl hover:bg-blue-700 transition-colors disabled:opacity-50"
          >
            <Plus size={15} /> 添加习惯
          </button>
        </div>
        {error && <p className="text-xs font-bold text-rose-500 mt-2">{error}</p>}
      </div>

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
                className="bg-white/70 backdrop-blur-xl border border-white rounded-[24px] p-5 shadow-sm flex items-center gap-4 hover:shadow-md transition-shadow group"
              >
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${styles.bubble}`}>
                  {ICON_MAP[habit.icon] ?? <Droplets size={20} />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h4 className="text-[15px] font-bold text-slate-700 truncate">{habit.name}</h4>
                    {streak > 0 && (
                      <span className="shrink-0 flex items-center gap-1 text-[10px] font-bold text-amber-500 bg-amber-50 px-2 py-0.5 rounded-full">
                        <Flame size={11} /> 连续 {streak} 天
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 mt-2.5">
                    {last14Days.map((key) => {
                      const checked = habit.checks.includes(key);
                      return (
                        <button
                          key={key}
                          type="button"
                          aria-label={`${key} 打卡${checked ? '（已打卡，点击取消）' : '（未打卡，点击补记）'}`}
                          onClick={() => void handleToggle(habit, key)}
                          className={`w-4 h-4 rounded-[5px] transition-all hover:scale-125 ${
                            checked ? styles.dot : 'bg-slate-100 hover:bg-slate-200'
                          } ${key === today ? 'ring-1 ring-blue-300' : ''}`}
                        />
                      );
                    })}
                    <span className="text-[10px] text-slate-300 font-bold ml-1">近 14 天</span>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={checkedToday ? `取消打卡：${habit.name}` : `打卡：${habit.name}`}
                  onClick={() => void handleToggle(habit, today)}
                  className={`w-11 h-11 shrink-0 rounded-full flex items-center justify-center border-2 transition-all active:scale-90 ${
                    checkedToday
                      ? `${styles.dot} border-transparent text-[var(--on-accent)] shadow-inner`
                      : `${styles.outline} bg-white hover:bg-slate-50`
                  }`}
                >
                  {checkedToday ? (
                    <Check size={18} className="animate-in zoom-in duration-200" />
                  ) : (
                    <CheckCircle2 size={18} className="opacity-60" />
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`删除习惯：${habit.name}`}
                  onClick={() => void handleDelete(habit)}
                  className="p-2 rounded-xl text-slate-200 hover:text-rose-500 hover:bg-rose-50 focus-visible:text-rose-500 transition-colors opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 shrink-0"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
