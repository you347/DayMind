'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { fetchHabits, toggleHabitCheck } from '../../lib/api';
import { todayKey } from '../../lib/date';
import type { HabitData } from '../types';
import IslandExpanded from './island/IslandExpanded';
import IslandPanel from './island/IslandPanel';
import {
  ISLAND_STATES,
  type IslandState,
  countPending,
  escapeTarget,
  findNextTask,
  formatCountdown,
  isDueSoon,
  isHabitChecked,
  minutesOfDay,
  nextSlotTime,
  recentKeys,
  taskProgress,
  weekCompletion,
  timeToMinutes,
  todayTasksOf,
} from './islandUtils';

const LOCK_KEY = 'daymind-island-lock';
const OFFSET_KEY = 'daymind-island-offset';
/** 习惯数据缓存 60s，避免每次展开都请求 */
const HABIT_TTL_MS = 60_000;

function readLock(): boolean {
  try {
    return localStorage.getItem(LOCK_KEY) === '1';
  } catch {
    return false;
  }
}

function readOffset(): number {
  try {
    const raw = Number(localStorage.getItem(OFFSET_KEY));
    return Number.isFinite(raw) ? raw : 0;
  } catch {
    return 0;
  }
}

function clampOffset(value: number): number {
  const half = window.innerWidth / 2 - 150;
  return Math.max(-half, Math.min(half, value));
}

/**
 * DayMind 灵动岛（Web 变体）。
 *
 * 遵循 docs 规格：四态尺寸表、内容层动画（不依赖窗口）、Esc 逐级回退、
 * 悬停/离开延时、点击外部收起。额外提供岛自身能力：水平拖拽并记忆位置、
 * 状态锁、专注倒计时联动、到点高亮、快捷添加与习惯打卡。
 *
 * 与规格的一处有意偏差：岛体背景用实色 #0A0C10 而非 rgba(0,0,0,0.82)。
 * 规格面向桌面壁纸，而本组件浮在信息密集的 Web 应用上，透明会让底层按钮与文字透上来。
 */
export default function DynamicIsland() {
  const tasks = useAppStore((state) => state.tasks);
  const toggleTask = useAppStore((state) => state.toggleTask);
  const addTask = useAppStore((state) => state.addTask);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const focus = useAppStore((state) => state.focus);
  const startFocus = useAppStore((state) => state.startFocus);
  const stopFocus = useAppStore((state) => state.stopFocus);

  const [state, setState] = useState<IslandState>('idle');
  const [locked, setLocked] = useState(false);
  const [offsetX, setOffsetX] = useState(0);
  const [now, setNow] = useState<Date | null>(null);
  const [dragging, setDragging] = useState(false);
  const [habits, setHabits] = useState<HabitData[]>([]);
  const [habitsLoadedAt, setHabitsLoadedAt] = useState(0);
  const [habitBusy, setHabitBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const islandRef = useRef<HTMLElement | null>(null);
  const enterTimer = useRef<number | null>(null);
  const leaveTimer = useRef<number | null>(null);
  const dragRef = useRef<{ startX: number; baseOffset: number; moved: boolean } | null>(null);
  /** 记住上次打开到的层级：收起后再点，直接回到面板而不是重新从展开开始 */
  const lastOpenRef = useRef<IslandState>('expanded');

  const meta = ISLAND_STATES[state];

  // 客户端挂载后再读本地偏好与时间：放到下一帧，避免 SSR 水合不一致与同步 setState
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setLocked(readLock());
      setOffsetX(readOffset());
      setNow(new Date());
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // 锁定时窗口尺寸保持不变，仅切换图标状态
  const go = useCallback(
    (next: IslandState) => {
      if (next === 'expanded' || next === 'panel') lastOpenRef.current = next;
      setState((current) => {
        if (locked && next !== current) return current;
        return next;
      });
    },
    [locked],
  );

  const handlePointerEnter = () => {
    if (locked || dragging) return;
    if (leaveTimer.current) {
      window.clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    }
    if (state !== 'idle') return;
    enterTimer.current = window.setTimeout(() => go('hover'), ISLAND_STATES.idle.enterDelay || 120);
  };

  const handlePointerLeave = () => {
    if (locked || dragging) return;
    if (enterTimer.current) {
      window.clearTimeout(enterTimer.current);
      enterTimer.current = null;
    }
    // 只有 hover 随鼠标离开回落；expanded/panel 是用户主动点开的，
    // 必须由 Esc / 点击外部 / 「收起」结束——否则输入时鼠标一动就闪回收起态。
    if (state !== 'hover') return;
    leaveTimer.current = window.setTimeout(
      () => go('idle'),
      ISLAND_STATES.hover.leaveDelay,
    );
  };

  // Esc 逐级回退；点击岛外收起
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || locked) return;
      setState((current) => (current === 'idle' ? current : escapeTarget(current)));
    };
    const onPointerDown = (event: PointerEvent) => {
      if (locked) return;
      const target = event.target as Node | null;
      if (target && islandRef.current?.contains(target)) return;
      setState('idle');
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [locked]);

  // 时钟：专注时每秒走，其余 30s 一次，减少重渲染
  useEffect(() => {
    const interval = focus ? 1000 : 30_000;
    const id = window.setInterval(() => setNow(new Date()), interval);
    return () => window.clearInterval(id);
  }, [focus]);

  // 窗口尺寸变化时把拖拽偏移拉回可视范围
  useEffect(() => {
    const onResize = () => setOffsetX((value) => clampOffset(value));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const loadHabits = useCallback(
    async (force = false) => {
      if (!force && Date.now() - habitsLoadedAt < HABIT_TTL_MS) return;
      try {
        const rows = await fetchHabits();
        setHabits(rows);
        setHabitsLoadedAt(Date.now());
      } catch {
        // 习惯是增强信息，拉取失败不打断岛的使用
      }
    },
    [habitsLoadedAt],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void loadHabits(), 0);
    return () => window.clearTimeout(timer);
  }, [loadHabits]);

  useEffect(() => {
    if (state !== 'expanded' && state !== 'panel') return;
    const timer = window.setTimeout(() => void loadHabits(), 0);
    return () => window.clearTimeout(timer);
  }, [state, loadHabits]);

  // 拖拽：只动水平方向，结束后持久化位置
  const handlePointerDown = (event: React.PointerEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest('button, input, textarea')) return;
    dragRef.current = { startX: event.clientX, baseOffset: offsetX, moved: false };
    setDragging(true);
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = event.clientX - drag.startX;
    if (Math.abs(delta) > 3) drag.moved = true;
    setOffsetX(clampOffset(drag.baseOffset + delta));
  };

  const handlePointerUp = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    if (!drag) return;

    if (!drag.moved) {
      // 未发生位移 → 视为点击：idle/hover 直接展开，避免依赖 click 命中目标。
      // 必须先取消待触发的 hover 定时器，否则它会在展开后把状态降回 hover。
      if (enterTimer.current) {
        window.clearTimeout(enterTimer.current);
        enterTimer.current = null;
      }
      if (leaveTimer.current) {
        window.clearTimeout(leaveTimer.current);
        leaveTimer.current = null;
      }
      if (state === 'idle' || state === 'hover') go(lastOpenRef.current);
      return;
    }

    try {
      localStorage.setItem(
        OFFSET_KEY,
        String(clampOffset(drag.baseOffset + (event.clientX - drag.startX))),
      );
    } catch {
      // 存储失败只影响下次位置，不影响使用
    }
  };

  const toggleLock = () => {
    const next = !locked;
    setLocked(next);
    try {
      localStorage.setItem(LOCK_KEY, next ? '1' : '0');
    } catch {
      // 忽略存储失败
    }
    if (!next) setState('idle');
  };

  const today = useMemo(() => todayKey(), []);
  const nowMinutes = now ? minutesOfDay(now) : 0;
  const todayTasks = useMemo(() => todayTasksOf(tasks, today), [tasks, today]);
  const nextTask = useMemo(() => findNextTask(todayTasks, nowMinutes), [todayTasks, nowMinutes]);
  const progress = taskProgress(todayTasks);
  const pending = countPending(todayTasks);
  const dueTask = useMemo(
    () => (now ? todayTasks.find((task) => !task.completed && isDueSoon(task.reminderAt, now)) : null),
    [todayTasks, now],
  );
  const uncheckedHabits = habits.filter((habit) => !isHabitChecked(habit, today));

  const focusRemaining = focus && now ? Math.max(0, focus.endsAt - now.getTime()) : 0;
  const focusClock = `${String(Math.floor(focusRemaining / 60_000)).padStart(2, '0')}:${String(
    Math.floor((focusRemaining % 60_000) / 1000),
  ).padStart(2, '0')}`;

  const headline = focus
    ? `专注中 · ${focus.title}`
    : dueTask
      ? `⏰ ${dueTask.title} 到点了`
      : nextTask
        ? `${nextTask.time} ${nextTask.title}`
        : pending > 0
          ? `还有 ${pending} 项待完成`
          : todayTasks.length > 0
            ? '今天全部完成'
            : '今天还没有安排';

  const secondary = focus
    ? focusClock
    : dueTask
      ? '该开始了'
      : nextTask
        ? formatCountdown(timeToMinutes(nextTask.time) - nowMinutes)
        : pending > 0
          ? `${progress.done}/${progress.total} 已完成`
          : todayTasks.length > 0
            ? '🎉'
            : '点击添加';

  const handleToggleHabit = async (habit: HabitData) => {
    const checked = isHabitChecked(habit, today);
    const previous = habits;
    setHabitBusy(habit.id);
    setError(null);
    setHabits((rows) =>
      rows.map((row) =>
        row.id === habit.id
          ? {
              ...row,
              checks: checked
                ? row.checks.filter((date) => date !== today)
                : [...row.checks, today].sort(),
            }
          : row,
      ),
    );
    try {
      await toggleHabitCheck(habit.id, today, !checked);
    } catch (cause) {
      setHabits(previous);
      setError(cause instanceof Error ? cause.message : '打卡失败，请重试');
    } finally {
      setHabitBusy(null);
    }
  };

  const handleAdd = async () => {
    const title = draft.trim();
    if (!title || adding) return;
    setAdding(true);
    setError(null);
    try {
      await addTask({
        title,
        date: today,
        time: nextSlotTime(now ?? new Date()),
        desc: '',
        priority: 'medium',
        repeatRule: 'none',
      });
      setDraft('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '添加失败，请重试');
    } finally {
      setAdding(false);
    }
  };

  const weekKeys = useMemo(() => recentKeys(today, 7), [today]);
  const weekBars = useMemo(() => weekCompletion(tasks, weekKeys), [tasks, weekKeys]);
  const weekDone = weekBars.reduce((sum, bar) => sum + bar.done, 0);
  const weekTotal = weekBars.reduce((sum, bar) => sum + bar.total, 0);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-50 hidden justify-center md:flex"
      aria-live="polite"
    >
      <div className="relative w-full" style={{ height: ISLAND_STATES.panel.height + 16 }}>
        <section
          ref={islandRef}
          data-testid="dynamic-island"
          role="region"
          aria-label="DayMind 灵动岛"
          tabIndex={0}
          onPointerEnter={handlePointerEnter}
          onPointerLeave={handlePointerLeave}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              if (state === 'idle' || state === 'hover') go(lastOpenRef.current);
            }
          }}
          style={{
            width: meta.width,
            height: meta.height,
            borderRadius: state === 'idle' ? 21 : 24,
            transform: `translateX(calc(-50% + ${offsetX}px))`,
            transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className={`pointer-events-auto absolute left-1/2 top-2 flex origin-top flex-col overflow-hidden bg-[#0A0C10] text-white outline-none select-none transition-[width,height,border-radius,box-shadow] duration-[420ms] motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-blue-400/70 ${
            dragging ? 'cursor-grabbing' : 'cursor-pointer'
          } ${
            state === 'expanded' || state === 'panel'
              ? 'shadow-[0_12px_32px_rgba(0,0,0,0.28)]'
              : 'shadow-none'
          }`}
        >
          {state === 'idle' && (
            <div className="flex h-full items-center gap-2 px-4 animate-in fade-in duration-150">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  dueTask ? 'bg-amber-400 animate-pulse' : focus ? 'bg-blue-400 animate-pulse' : 'bg-emerald-400'
                }`}
              />
              <span className="truncate text-[13px] font-semibold" title={`${headline} · ${secondary}`}>
                {headline}
              </span>
              <span className="ml-auto shrink-0 text-[11px] font-medium text-white/60">{secondary}</span>
            </div>
          )}

          {state === 'hover' && (
            <div className="flex h-full items-center gap-3 px-4 animate-in fade-in slide-in-from-top-1 duration-150">
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-[13px] font-semibold">{headline}</span>
                <span className="text-[10px] text-white/55">
                  {todayTasks.length > 0
                    ? `今日 ${progress.done}/${progress.total} · ${progress.percent}%`
                    : '今天还没有任务'}
                </span>
              </div>
              <div className="ml-auto flex items-center gap-2">
                <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full bg-emerald-400 transition-[width] duration-300"
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
                <ChevronRight size={14} className="text-white/45" />
              </div>
            </div>
          )}

          {state === 'expanded' && (
            <IslandExpanded
              focus={focus}
              focusClock={focusClock}
              nextTask={nextTask}
              headline={headline}
              nowMinutes={nowMinutes}
              todayTasks={todayTasks}
              progress={progress}
              uncheckedHabits={uncheckedHabits}
              onStartFocus={(task) => startFocus(task, 25)}
              onToggleHabit={(habit) => void handleToggleHabit(habit)}
              onMore={() => go('panel')}
            />
          )}

          {state === 'panel' && (
            <IslandPanel
              today={today}
              progress={progress}
              locked={locked}
              onToggleLock={toggleLock}
              todayTasks={todayTasks}
              onToggleTask={(taskId) => void toggleTask(taskId)}
              draft={draft}
              onDraftChange={setDraft}
              onAdd={() => void handleAdd()}
              now={now}
              habits={habits}
              habitBusy={habitBusy}
              onToggleHabit={(habit) => void handleToggleHabit(habit)}
              weekKeys={weekKeys}
              weekBars={weekBars}
              weekDone={weekDone}
              weekTotal={weekTotal}
              focus={focus}
              focusClock={focusClock}
              onStopFocus={stopFocus}
              error={error}
              onAskAi={() => {
                setActiveView('today');
                setState('idle');
                window.setTimeout(() => window.dispatchEvent(new Event('daymind:focus-chat')), 60);
              }}
              onOpenToday={() => {
                setActiveView('today');
                setState('idle');
              }}
              onCollapse={() => setState('expanded')}
            />
          )}
        </section>
      </div>
    </div>
  );
}
