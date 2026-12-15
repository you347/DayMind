'use client';
import React, { useMemo } from 'react';
import { isTaskOnDate, useAppStore } from '../store/useAppStore';
import { todayKey } from '../../lib/date';
import type { Mood } from '../types';

const MOOD_META: Record<Mood, { emoji: string; label: string }> = {
  happy: { emoji: '😄', label: '开心' },
  sad: { emoji: '😔', label: '难过' },
  anxious: { emoji: '😰', label: '焦虑' },
  tired: { emoji: '😪', label: '疲惫' },
  focused: { emoji: '🎯', label: '专注' },
  peaceful: { emoji: '🌿', label: '平静' },
};

/** 窄屏今日概览：今日完成进度、能量滑条与心情。手机、平板和较窄的桌面窗口（右栏未常驻时）都靠它显示 */
export default function MobileGlance(): React.JSX.Element {
  const energy = useAppStore((state) => state.energy);
  const setEnergy = useAppStore((state) => state.setEnergy);
  const mood = useAppStore((state) => state.mood);
  const tasks = useAppStore((state) => state.tasks);

  const { total, completed, percent } = useMemo(() => {
    const todayTasks = tasks.filter((task) => isTaskOnDate(task, todayKey()));
    const done = todayTasks.filter((task) => task.completed).length;
    return {
      total: todayTasks.length,
      completed: done,
      percent: todayTasks.length > 0 ? Math.round((Math.min(done, todayTasks.length) / todayTasks.length) * 100) : 0,
    };
  }, [tasks]);

  const moodMeta: { emoji: string; label: string } | undefined = MOOD_META[mood];

  return (
    <section className="2xl:hidden px-4 pt-3">
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-3 shadow-sm backdrop-blur-xl md:px-4">
        <div className="flex items-center justify-between gap-3 md:gap-5">
          <div className="min-w-0 flex-1 md:flex md:items-center md:gap-4">
            <div className="flex items-center justify-between gap-2 md:shrink-0 md:justify-start md:gap-3">
              <span className="text-xs font-semibold text-[var(--ink-muted)]">今日</span>
              <span className="text-sm font-bold tabular-nums text-[var(--ink-strong)]">
                {completed}/{total}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-soft)] md:mt-0 md:flex-1">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-500"
                style={{ width: `${percent}%` }}
              />
            </div>
            <p className="mt-1 text-xs text-[var(--ink-muted)] md:hidden">
              {total === 0 ? '今天还没有安排' : `已完成 ${percent}%`}
            </p>
          </div>

          <div className="flex w-32 shrink-0 flex-col items-end gap-1 md:w-auto md:flex-row md:items-center md:gap-3">
            <div className="flex items-center gap-1.5 md:shrink-0">
              {moodMeta?.emoji ? (
                <span className="text-base" aria-hidden="true">
                  {moodMeta.emoji}
                </span>
              ) : null}
              <span className="text-xs font-medium text-[var(--ink-muted)]">{moodMeta?.label ?? mood}</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={energy}
              onChange={(event) => setEnergy(Number(event.target.value))}
              aria-label="能量值"
              className="w-full cursor-pointer accent-[var(--accent)] md:w-36"
            />
          </div>
        </div>
      </div>
    </section>
  );
}