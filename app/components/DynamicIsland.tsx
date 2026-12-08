'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Check,
  ChevronRight,
  Clock3,
  Lock,
  Play,
  Plus,
  Sparkles,
  Square,
  Unlock,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import NotificationCenter from './NotificationCenter';
import { fetchHabits, toggleHabitCheck } from '../../lib/api';
import { todayKey } from '../../lib/date';
import type { HabitData } from '../types';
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

/** Electron preload 暴露的门面；浏览器里为 undefined，组件退化为纯 CSS 尺寸 */
interface IslandBridge {
  resize: (state: string) => Promise<{ width: number; height: number } | null>;
  passthrough: (enabled: boolean) => void;
  drag: (dx: number, dy: number) => void;
  dragEnd: () => void;
  openApp: () => void;
  onStateChange: (cb: (state: string) => void) => () => void;
}

declare global {
  interface Window {
    island?: IslandBridge;
    /** 冒烟测试钩子：桌面壳用 executeJavaScript 切状态 */
    __daymindIslandGo?: (state: string) => void;
  }
}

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
export default function DynamicIsland({ desktop = false }: { desktop?: boolean }) {
  const tasks = useAppStore((state) => state.tasks);
  const notifications = useAppStore((state) => state.notifications);
  const dismissNotification = useAppStore((state) => state.dismissNotification);
  const toggleTask = useAppStore((state) => state.toggleTask);
  const addTask = useAppStore((state) => state.addTask);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const focus = useAppStore((state) => state.focus);
  const startFocus = useAppStore((state) => state.startFocus);
  const stopFocus = useAppStore((state) => state.stopFocus);
  const account = useAppStore((state) => state.account);
  const ready = useAppStore((state) => state.ready);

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
  const [dismissing, setDismissing] = useState(false);
  const [centerOpen, setCenterOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const islandRef = useRef<HTMLElement | null>(null);
  const enterTimer = useRef<number | null>(null);
  const leaveTimer = useRef<number | null>(null);
  const dragRef = useRef<{ startX: number; baseOffset: number; moved: boolean; lastX: number; lastY: number } | null>(null);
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

  // ── 桌面壳模式（Electron 悬浮窗）──────────────────────────────────
  const authedForWindow = ready ? account !== null : null;

  // 未登录时强制回到 idle，保证「登录」按钮始终可见可点（渲染期调整）
  if (desktop && authedForWindow === false && state !== 'idle') {
    setState('idle');
  }

  // 状态变化 → 主进程按状态表调整真实窗口尺寸；idle 时鼠标穿透
  useEffect(() => {
    if (!desktop) return;
    window.island?.resize(state);
    window.island?.passthrough(state === 'idle' && authedForWindow !== false);
  }, [desktop, state, authedForWindow]);

  // 桌面壳里没有 AppShell，由岛自行拉取快照并轮询
  useEffect(() => {
    if (!desktop) return;
    const kick = window.setTimeout(() => void useAppStore.getState().bootstrap(), 0);
    const interval = window.setInterval(() => void useAppStore.getState().bootstrap(), 30_000);
    return () => {
      window.clearTimeout(kick);
      window.clearInterval(interval);
    };
  }, [desktop]);

  // 穿透态收不到 pointerenter，只能靠 forward 过来的 mousemove 唤醒悬停
  useEffect(() => {
    if (!desktop) return;
    const onMove = () => {
      if (state !== 'idle' || locked || enterTimer.current) return;
      enterTimer.current = window.setTimeout(() => {
        enterTimer.current = null;
        go('hover');
      }, ISLAND_STATES.idle.enterDelay || 120);
    };
    const onLeave = () => {
      if (state !== 'hover') return;
      if (leaveTimer.current) window.clearTimeout(leaveTimer.current);
      leaveTimer.current = window.setTimeout(() => go('idle'), ISLAND_STATES.hover.leaveDelay);
    };
    window.addEventListener('mousemove', onMove);
    document.addEventListener('mouseleave', onLeave);
    return () => {
      window.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseleave', onLeave);
    };
  }, [desktop, state, locked, go]);

  // 主进程在显示器/缩放变化时要求回到 idle
  useEffect(() => {
    if (!desktop) return;
    const off = window.island?.onStateChange((next) => {
      if (next === 'idle') go('idle');
    });
    return () => off?.();
  }, [desktop, go]);

  // 冒烟钩子：桌面壳用 executeJavaScript 切状态截图
  useEffect(() => {
    if (!desktop) return;
    window.__daymindIslandGo = (next) => {
      if (next === 'idle' || next === 'hover' || next === 'expanded' || next === 'panel') {
        go(next);
      }
    };
    return () => {
      delete window.__daymindIslandGo;
    };
  }, [desktop, go]);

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

  // 拖拽：页面内版本只动水平方向并记忆位置；桌面壳里拖的是真实窗口
  const handlePointerDown = (event: React.PointerEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest('button, input, textarea')) return;
    dragRef.current = {
      startX: event.clientX,
      baseOffset: offsetX,
      moved: false,
      lastX: event.clientX,
      lastY: event.clientY,
    };
    setDragging(true);
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (desktop) {
      const dx = event.clientX - drag.lastX;
      const dy = event.clientY - drag.lastY;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      if (drag.moved) {
        window.island?.drag(dx, dy);
        drag.lastX = event.clientX;
        drag.lastY = event.clientY;
      }
      return;
    }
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
      if (state === 'idle' || state === 'hover') {
        go(notifications.length > 0 ? 'panel' : lastOpenRef.current);
      }
      return;
    }

    if (desktop) {
      window.island?.dragEnd();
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
  const notification = notifications[0] ?? null;

  const focusRemaining = focus && now ? Math.max(0, focus.endsAt - now.getTime()) : 0;
  const focusClock = `${String(Math.floor(focusRemaining / 60_000)).padStart(2, '0')}:${String(
    Math.floor((focusRemaining % 60_000) / 1000),
  ).padStart(2, '0')}`;

  const headline = notification
    ? notification.title
    : focus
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

  const secondary = notification
    ? 'Verbot 提醒'
    : focus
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

  const handleDismissNotification = async () => {
    if (!notification || dismissing) return;
    setDismissing(true);
    setError(null);
    try {
      await dismissNotification(notification.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '关闭提醒失败');
    } finally {
      setDismissing(false);
    }
  };

  const weekKeys = useMemo(() => recentKeys(today, 7), [today]);
  const weekBars = useMemo(() => weekCompletion(tasks, weekKeys), [tasks, weekKeys]);
  const weekDone = weekBars.reduce((sum, bar) => sum + bar.done, 0);
  const weekTotal = weekBars.reduce((sum, bar) => sum + bar.total, 0);

  // 桌面壳未登录时只显示登录条，其余内容隐藏
  const showContent = !desktop || !ready || account !== null;

  return (
    <div
      className={
        desktop
          ? 'fixed inset-0 flex justify-center'
          : 'pointer-events-none fixed inset-x-0 top-0 z-50 hidden justify-center md:flex'
      }
      aria-live="polite"
    >
      <div
        className="relative h-full w-full"
        style={desktop ? undefined : { height: ISLAND_STATES.panel.height + 16 }}
      >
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
              if (state === 'idle' || state === 'hover') {
                go(notifications.length > 0 ? 'panel' : lastOpenRef.current);
              }
            }
          }}
          style={{
            width: meta.width,
            height: meta.height,
            borderRadius: state === 'idle' ? 21 : 24,
            transform: desktop ? 'translateX(-50%)' : `translateX(calc(-50% + ${offsetX}px))`,
            transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className={`dm-dark-surface pointer-events-auto absolute left-1/2 ${desktop ? 'top-3' : 'top-2'} flex origin-top flex-col overflow-hidden bg-[#0A0C10] text-white outline-none select-none ${
            desktop
              ? ''
              : 'transition-[width,height,border-radius,box-shadow] duration-[420ms] motion-reduce:transition-none'
          } focus-visible:ring-2 focus-visible:ring-blue-400/70 ${
            dragging ? 'cursor-grabbing' : 'cursor-pointer'
          } ${
            state === 'expanded' || state === 'panel'
              ? 'shadow-[0_12px_32px_rgba(0,0,0,0.28)]'
              : 'shadow-none'
          }`}
        >
          {desktop && ready && !account && (
            <div className="flex h-full items-center gap-2 px-4">
              <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" />
              <span className="truncate text-[13px] font-semibold">未登录 DayMind</span>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  window.island?.openApp();
                }}
                className="ml-auto shrink-0 rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-slate-900"
              >
                登录
              </button>
            </div>
          )}

          {showContent && state === 'idle' && (
            <div className="flex h-full items-center gap-2 px-4 animate-in fade-in duration-150">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  notification || dueTask
                    ? 'bg-amber-400 animate-pulse'
                    : focus
                      ? 'bg-blue-400 animate-pulse'
                      : 'bg-emerald-400'
                }`}
              />
              <span className="truncate text-[13px] font-semibold" title={`${headline} · ${secondary}`}>
                {headline}
              </span>
              <span className="ml-auto shrink-0 text-[11px] font-medium text-white/60">{secondary}</span>
            </div>
          )}

          {showContent && state === 'hover' && (
            <div className="flex h-full items-center gap-3 px-4 animate-in fade-in slide-in-from-top-1 duration-150">
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-[13px] font-semibold">{headline}</span>
                <span className="max-w-[300px] truncate text-[10px] text-white/55">
                  {notification?.body ||
                    (todayTasks.length > 0
                      ? `今日 ${progress.done}/${progress.total} · ${progress.percent}%`
                      : '今天还没有任务')}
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

          {showContent && state === 'expanded' && (
            <div className="flex h-full gap-4 px-5 py-3 animate-in fade-in slide-in-from-top-1 duration-150">
              <div className="flex min-w-0 flex-1 flex-col justify-center">
                <span className="text-[10px] font-bold tracking-wide text-white/45">
                  {notification ? 'Verbot 提醒' : nextTask ? '接下来' : focus ? '专注中' : '今日状态'}
                </span>
                <span className="mt-1 truncate text-[15px] font-bold">
                  {notification ? notification.title : focus ? focus.title : nextTask ? nextTask.title : headline}
                </span>
                <span className="mt-0.5 truncate text-[11px] text-white/55">
                  {notification
                    ? notification.body
                    : focus
                      ? `剩余 ${focusClock}`
                      : nextTask
                        ? `${nextTask.time} · ${formatCountdown(timeToMinutes(nextTask.time) - nowMinutes)}`
                        : `${progress.done}/${progress.total} 已完成`}
                </span>
              </div>

              <div className="hidden min-w-0 flex-[1.1] flex-col justify-center gap-1.5 border-l border-white/10 pl-4 lg:flex">
                {todayTasks
                  .filter((task) => !task.completed)
                  .slice(0, 3)
                  .map((task) => (
                  <div key={task.id} className="flex items-center gap-2 text-[11px]">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        task.completed
                          ? 'bg-white/25'
                          : task.priority === 'high'
                            ? 'bg-rose-400'
                            : 'bg-blue-400'
                      }`}
                    />
                    <span className={`shrink-0 tabular-nums text-white/45 ${task.completed ? 'line-through' : ''}`}>
                      {task.time}
                    </span>
                    <span className={`truncate ${task.completed ? 'text-white/35 line-through' : 'text-white/80'}`}>
                      {task.title}
                    </span>
                  </div>
                ))}
                {todayTasks.length === 0 && (
                  <span className="text-[11px] text-white/45">还没有任务，展开后可快速添加</span>
                )}
              </div>

              <div className="flex shrink-0 flex-col items-end justify-center gap-2">
                {nextTask && !focus && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      startFocus({ id: nextTask.id, title: nextTask.title }, 25);
                    }}
                    className="flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-slate-900 hover:bg-white/90"
                  >
                    <Play size={11} /> 专注 25 分钟
                  </button>
                )}
                {uncheckedHabits.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    {uncheckedHabits.slice(0, 3).map((habit) => (
                      <button
                        key={habit.id}
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleToggleHabit(habit);
                        }}
                        className="rounded-full border border-white/20 px-2 py-1 text-[10px] text-white/75 hover:border-white/40 hover:bg-white/10"
                        title={`打卡「${habit.name}」`}
                      >
                        {habit.name}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  data-testid="island-more"
                  onClick={(event) => {
                    event.stopPropagation();
                    go('panel');
                  }}
                  className="flex items-center gap-0.5 text-[10px] font-bold text-white/55 hover:text-white"
                >
                  更多 <ChevronRight size={11} />
                </button>
              </div>
            </div>
          )}

          {showContent && state === 'panel' && (
            <div className="flex h-full flex-col animate-in fade-in duration-150">
              <div className="flex items-center justify-between px-5 pt-3 pb-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-[13px] font-bold">今日</span>
                  <span className="text-[11px] text-white/45">
                    {today.slice(5).replace('-', '月')}日 · 完成 {progress.done}/{progress.total}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    data-testid="island-notifications"
                    onClick={(event) => {
                      event.stopPropagation();
                      setCenterOpen(true);
                    }}
                    aria-label={`通知中心${notifications.length > 0 ? `，${notifications.length} 条未读` : ''}`}
                    className="relative rounded-lg p-1.5 text-white/45 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <BellRing size={14} />
                    {notifications.length > 0 && (
                      <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-bold leading-none text-white">
                        {notifications.length > 9 ? '9+' : notifications.length}
                      </span>
                    )}
                  </button>
                  <div className="h-1.5 w-32 overflow-hidden rounded-full bg-white/15">
                    <div
                      className="h-full rounded-full bg-emerald-400"
                      style={{ width: `${progress.percent}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleLock();
                    }}
                    aria-label={locked ? '解除锁定' : '锁定灵动岛'}
                    className={`rounded-lg p-1.5 transition-colors ${
                      locked ? 'bg-amber-400/20 text-amber-300' : 'text-white/45 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {locked ? <Lock size={14} /> : <Unlock size={14} />}
                  </button>
                </div>
              </div>

              {notification && (
                <div className="mx-5 mb-2 flex items-start gap-2 rounded-xl border border-amber-300/20 bg-amber-300/10 px-3 py-2">
                  <BellRing size={14} className="mt-0.5 shrink-0 text-amber-300" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-bold text-[#FDE68A]">{notification.title}</p>
                    <p className="mt-0.5 line-clamp-2 text-[10px] leading-relaxed text-white/65">
                      {notification.body}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      void handleDismissNotification();
                    }}
                    disabled={dismissing}
                    className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold text-white/80 hover:bg-white/20 disabled:opacity-50"
                  >
                    知道了
                  </button>
                </div>
              )}

              <div className="grid min-h-0 flex-1 grid-cols-[1.15fr_0.85fr] gap-4 px-5 pb-2">
                <div className="flex min-h-0 flex-col">
                  <span className="mb-1.5 text-[10px] font-bold tracking-wide text-white/40">今日任务</span>
                  <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
                    {todayTasks.length === 0 && (
                      <p className="py-6 text-center text-[11px] text-white/40">
                        今天还没有安排，在下方快速添加一条
                      </p>
                    )}
                    {todayTasks.map((task) => (
                      <div
                        key={task.id}
                        className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5"
                      >
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            void toggleTask(task.id);
                          }}
                          aria-pressed={task.completed}
                          aria-label={`${task.completed ? '取消完成' : '完成'} ${task.title}`}
                          className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border transition-colors ${
                            task.completed
                              ? 'border-emerald-400 bg-emerald-400 text-slate-900'
                              : 'border-white/30 text-transparent hover:border-white/60'
                          }`}
                        >
                          <Check size={10} strokeWidth={3} />
                        </button>
                        <span className="w-10 shrink-0 text-[11px] tabular-nums text-white/40">{task.time}</span>
                        <span
                          className={`truncate text-[12px] ${
                            task.completed ? 'text-white/35 line-through' : 'text-white/85'
                          }`}
                        >
                          {task.title}
                        </span>
                        {task.priority === 'high' && !task.completed && (
                          <span className="ml-auto shrink-0 rounded bg-rose-400/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                            重要
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="mt-2 flex items-center gap-2 rounded-xl bg-white/5 px-2 py-1.5">
                    <Plus size={12} className="shrink-0 text-white/40" />
                    <input
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === 'Enter') void handleAdd();
                      }}
                      onClick={(event) => event.stopPropagation()}
                      placeholder="快速添加任务，回车保存"
                      aria-label="快速添加任务"
                      className="min-w-0 flex-1 bg-transparent text-[11px] text-white placeholder:text-white/35 focus:outline-none"
                      maxLength={80}
                    />
                    <span className="shrink-0 text-[10px] text-white/30">{nextSlotTime(now ?? new Date())}</span>
                  </div>
                </div>

                <div className="flex min-h-0 flex-col border-l border-white/10 pl-4">
                  <span className="mb-1.5 text-[10px] font-bold tracking-wide text-white/40">习惯打卡</span>
                  <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
                    {habits.length === 0 && (
                      <p className="py-4 text-[11px] text-white/40">还没有设置习惯</p>
                    )}
                    {habits.slice(0, 5).map((habit) => {
                      const checked = isHabitChecked(habit, today);
                      return (
                        <div key={habit.id} className="flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-white/5">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              void handleToggleHabit(habit);
                            }}
                            disabled={habitBusy === habit.id}
                            aria-pressed={checked}
                            className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border transition-colors ${
                              checked
                                ? 'border-emerald-400 bg-emerald-400 text-slate-900'
                                : 'border-white/30 text-transparent hover:border-white/60'
                            }`}
                          >
                            <Check size={10} strokeWidth={3} />
                          </button>
                          <span className={`truncate text-[11px] ${checked ? 'text-white/45' : 'text-white/80'}`}>
                            {habit.name}
                          </span>
                          <div className="ml-auto flex shrink-0 items-center gap-[3px]">
                            {weekKeys.map((key) => (
                              <span
                                key={key}
                                title={key}
                                className={`h-1.5 w-1.5 rounded-full ${
                                  habit.checks.includes(key) ? 'bg-emerald-400/80' : 'bg-white/15'
                                }`}
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-2">
                    <div className="mb-1 flex items-center justify-between text-[10px] text-white/40">
                      <span>近 7 天</span>
                      <span>
                        {weekDone}/{weekTotal} 完成
                      </span>
                    </div>
                    <div className="flex h-9 items-end gap-1.5">
                      {weekBars.map((bar) => (
                        <div key={bar.key} className="flex min-w-0 flex-1 flex-col items-center gap-0.5" title={`${bar.key} ${bar.done}/${bar.total}`}>
                          <div className="flex h-6 w-full items-end overflow-hidden rounded-[7px] bg-white/10">
                            <div
                              className="w-full rounded-[7px] bg-emerald-400/80 transition-[height] duration-300"
                              style={{ height: `${bar.percent}%` }}
                            />
                          </div>
                          <span className="text-[9px] text-white/35">{bar.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-2 flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-[11px]">
                    <span className="flex items-center gap-1.5 text-white/50">
                      <Clock3 size={12} /> 专注
                    </span>
                    {focus ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          stopFocus();
                        }}
                        className="flex items-center gap-1 rounded-full bg-white/10 px-2 py-1 text-[10px] font-bold text-white/80 hover:bg-white/20"
                      >
                        <Square size={9} /> {focusClock} · 结束
                      </button>
                    ) : (
                      <span className="text-white/35">未开始</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-white/10 px-5 py-2">
                <span className="flex items-center gap-1 text-[10px] text-white/35">
                  <Sparkles size={11} /> 拖动可移动 · Esc 收起
                </span>
                <div className="flex items-center gap-2">
                  {error && (
                    <span className="max-w-[180px] truncate text-[10px] text-rose-300" role="alert">
                      {error}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setActiveView('today');
                      setState('idle');
                      if (desktop) {
                        window.island?.openApp();
                        return;
                      }
                      window.setTimeout(() => window.dispatchEvent(new Event('daymind:focus-chat')), 60);
                    }}
                    className="flex items-center gap-1 rounded-full border border-white/20 px-3 py-1.5 text-[11px] font-semibold text-white/80 hover:bg-white/10"
                  >
                    <Sparkles size={11} /> 问 AI
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setActiveView('today');
                      setState('idle');
                      if (desktop) window.island?.openApp();
                    }}
                    className="rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-slate-900 hover:bg-white/90"
                  >
                    打开今日计划
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setState('expanded');
                    }}
                    className="rounded-full border border-white/20 px-3 py-1.5 text-[11px] font-semibold text-white/70 hover:bg-white/10"
                  >
                    收起
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>

        {centerOpen && <NotificationCenter onClose={() => setCenterOpen(false)} />}
      </div>
    </div>
  );
}
