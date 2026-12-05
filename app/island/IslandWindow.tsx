'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, Check, ChevronRight, ExternalLink, Plus } from 'lucide-react';
import { dismissNotification } from '../../lib/api';
import { todayKey } from '../../lib/date';
import type { HabitData, NotificationData, TaskData } from '../../app/types';
import {
  type IslandState,
  countPending,
  escapeTarget,
  findNextTask,
  formatCountdown,
  isHabitChecked,
  minutesOfDay,
  nextSlotTime,
  recentKeys,
  taskProgress,
  timeToMinutes,
  todayTasksOf,
  weekCompletion,
} from '../../app/components/islandUtils';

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

class Unauthorized extends Error {}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (response.status === 401) throw new Unauthorized();
  const payload = (await response.json().catch(() => null)) as
    | { ok: true; data: T }
    | { ok: false; error: { message: string } }
    | null;
  if (!payload || payload.ok !== true) {
    throw new Error(payload && 'error' in payload ? payload.error.message : '请求失败');
  }
  return payload.data;
}

/**
 * 桌面壳专用岛体：窗口尺寸由主进程按状态表切换，这里只负责内容。
 * 与页面内 DynamicIsland 共用 islandUtils，但去掉了拖拽/锁定等页内样式逻辑
 * （拖拽改为移动真实窗口）。
 */
export default function IslandWindow() {
  const [state, setState] = useState<IslandState>('idle');
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [tasks, setTasks] = useState<TaskData[]>([]);
  const [notifications, setNotifications] = useState<NotificationData[]>([]);
  const [habits, setHabits] = useState<HabitData[]>([]);
  const [now, setNow] = useState<Date>(() => new Date());
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastOpenRef = useRef<IslandState>('expanded');
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const authedRef = useRef<boolean | null>(null);
  const leaveTimer = useRef<number | null>(null);
  const enterTimer = useRef<number | null>(null);

  const today = useMemo(() => todayKey(), []);

  const go = useCallback((next: IslandState) => {
    if (next === 'expanded' || next === 'panel') lastOpenRef.current = next;
    setState(next);
    window.island?.resize(next);
    // idle 默认穿透；未登录时保持可点击，否则「登录」按钮点不到
    window.island?.passthrough(next === 'idle' ? authedRef.current !== false : false);
  }, []);

  const load = useCallback(async () => {
    try {
      const [statePayload, habitRows] = await Promise.all([
        call<{ tasks: TaskData[]; notifications: NotificationData[] }>('/api/state'),
        call<HabitData[]>('/api/habits'),
      ]);
      setTasks(statePayload.tasks ?? []);
      setNotifications(statePayload.notifications ?? []);
      setHabits(habitRows ?? []);
      setAuthed(true);
    } catch (cause) {
      if (cause instanceof Unauthorized) {
        setAuthed(false);
        return;
      }
      setError(cause instanceof Error ? cause.message : '加载失败');
    }
  }, []);

  // 首次加载 + 30s 轮询；未登录时 3s 轮询，登录后自动接上
  useEffect(() => {
    const kick = window.setTimeout(() => void load(), 0);
    const interval = window.setInterval(() => void load(), authed === false ? 3000 : 30_000);
    return () => {
      window.clearTimeout(kick);
      window.clearInterval(interval);
    };
  }, [load, authed]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // 穿透态拿不到 pointerenter，只能靠 forward 过来的 mousemove 唤醒悬停
  useEffect(() => {
    const onMove = () => {
      if (state !== 'idle' || enterTimer.current) return;
      enterTimer.current = window.setTimeout(() => {
        enterTimer.current = null;
        go('hover');
      }, 120);
    };
    const onLeave = () => {
      if (state !== 'hover') return;
      if (leaveTimer.current) window.clearTimeout(leaveTimer.current);
      leaveTimer.current = window.setTimeout(() => go('idle'), 220);
    };
    window.addEventListener('mousemove', onMove);
    document.addEventListener('mouseleave', onLeave);
    return () => {
      window.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseleave', onLeave);
    };
  }, [state, go]);

  // 未登录时关闭穿透，保证「登录」可点；登录后恢复 idle 穿透
  useEffect(() => {
    authedRef.current = authed;
    if (state === 'idle') window.island?.passthrough(authed !== false);
  }, [authed, state]);

  // 主进程通知（显示器/缩放变化）时回到 idle 并重新同步窗口尺寸
  useEffect(() => {
    const off = window.island?.onStateChange((next) => {
      if (next === 'idle') go('idle');
    });
    return () => off?.();
  }, [go]);

  // 初始把窗口对齐到 idle；并暴露冒烟钩子供桌面壳截图自检
  useEffect(() => {
    window.island?.resize('idle');
    window.island?.passthrough(true);
    window.__daymindIslandGo = (next) => {
      if (next === 'idle' || next === 'hover' || next === 'expanded' || next === 'panel') {
        go(next);
      }
    };
    return () => {
      delete window.__daymindIslandGo;
    };
  }, [go]);

  const todayTasks = useMemo(() => todayTasksOf(tasks, today), [tasks, today]);
  const nowMinutes = minutesOfDay(now);
  const nextTask = useMemo(() => findNextTask(todayTasks, nowMinutes), [todayTasks, nowMinutes]);
  const progress = taskProgress(todayTasks);
  const pending = countPending(todayTasks);
  const weekKeys = useMemo(() => recentKeys(today, 7), [today]);
  const weekBars = useMemo(() => weekCompletion(tasks, weekKeys), [tasks, weekKeys]);
  const notification = notifications[0] ?? null;

  const headline = notification
    ? notification.title
    : nextTask
      ? `${nextTask.time} ${nextTask.title}`
      : pending > 0
        ? `还有 ${pending} 项待完成`
        : todayTasks.length > 0
          ? '今天全部完成'
          : '今天还没有安排';
  const secondary = notification
    ? 'Verbot 提醒'
    : nextTask
      ? formatCountdown(timeToMinutes(nextTask.time) - nowMinutes)
      : `${progress.done}/${progress.total}`;

  const handleEnter = () => {
    if (state !== 'idle') return;
    if (enterTimer.current) window.clearTimeout(enterTimer.current);
    enterTimer.current = window.setTimeout(() => go('hover'), 120);
  };

  const handleLeave = () => {
    if (enterTimer.current) window.clearTimeout(enterTimer.current);
    if (state !== 'hover') return;
    leaveTimer.current = window.setTimeout(() => go('idle'), 220);
  };

  // Esc 逐级回退
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setState((current) => {
        const next = current === 'idle' ? current : escapeTarget(current);
        window.island?.resize(next);
        window.island?.passthrough(next === 'idle');
        return next;
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // 点击岛外收起（窗口只比岛大 12px，几乎等同点空白）
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (target as HTMLElement).closest('[data-island-body]')) return;
      if (state !== 'idle') go('idle');
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [state, go]);

  const handleToggleTask = async (task: TaskData) => {
    setBusy(true);
    setTasks((rows) =>
      rows.map((row) => (row.id === task.id ? { ...row, completed: !row.completed } : row)),
    );
    try {
      await call(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ completed: !task.completed }),
      });
    } catch (cause) {
      setTasks((rows) =>
        rows.map((row) => (row.id === task.id ? { ...row, completed: task.completed } : row)),
      );
      setError(cause instanceof Error ? cause.message : '更新失败');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleHabit = async (habit: HabitData) => {
    const checked = isHabitChecked(habit, today);
    setBusy(true);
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
      await call(`/api/habits/${habit.id}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ date: today, checked: !checked }),
      });
    } catch (cause) {
      setHabits((rows) => rows.map((row) => (row.id === habit.id ? habit : row)));
      setError(cause instanceof Error ? cause.message : '打卡失败');
    } finally {
      setBusy(false);
    }
  };

  const handleAdd = async () => {
    const title = draft.trim();
    if (!title || busy) return;
    setBusy(true);
    try {
      const created = await call<TaskData[]>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title,
          date: today,
          time: nextSlotTime(now),
          desc: '',
          priority: 'medium',
          repeatRule: 'none',
        }),
      });
      setTasks((rows) => [...rows, ...created]);
      setDraft('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '添加失败');
    } finally {
      setBusy(false);
    }
  };

  const handleDismissNotification = async () => {
    if (!notification || busy) return;
    const previous = notifications;
    setNotifications((rows) => rows.filter((item) => item.id !== notification.id));
    setBusy(true);
    try {
      await dismissNotification(notification.id);
    } catch (cause) {
      setNotifications(previous);
      setError(cause instanceof Error ? cause.message : '关闭提醒失败');
    } finally {
      setBusy(false);
    }
  };

  const handleDragStart = (event: React.PointerEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest('button, input')) return;
    dragRef.current = { x: event.clientX, y: event.clientY, moved: false };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };

  const handleDragMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    if (drag.moved) {
      window.island?.drag(dx, dy);
      drag.x = event.clientX;
      drag.y = event.clientY;
    }
  };

  const handleDragEnd = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    dragRef.current = null;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    if (drag?.moved) {
      window.island?.dragEnd();
      return;
    }
    if (state === 'idle' || state === 'hover') {
      go(notification ? 'panel' : lastOpenRef.current);
    }
  };

  return (
    <div className="h-screen w-screen overflow-hidden bg-transparent p-3">
      <section
        data-island-body
        data-testid="island-window-body"
        onPointerEnter={handleEnter}
        onPointerLeave={handleLeave}
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (state === 'idle' || state === 'hover') {
      go(notification ? 'panel' : lastOpenRef.current);
    }
          }
        }}
        tabIndex={0}
        role="region"
        aria-label="DayMind 灵动岛"
        style={{ borderRadius: state === 'idle' ? 21 : 24 }}
        className="flex h-full w-full cursor-pointer flex-col overflow-hidden bg-[#0A0C10] text-white outline-none select-none"
      >
        {authed === false && (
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

        {authed !== false && state === 'idle' && (
          <div className="flex h-full items-center gap-2 px-4">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                notification ? 'bg-amber-400 animate-pulse' : nextTask ? 'bg-emerald-400' : 'bg-blue-400'
              }`}
            />
            <span className="truncate text-[13px] font-semibold">{headline}</span>
            <span className="ml-auto shrink-0 text-[11px] text-white/60">{secondary}</span>
          </div>
        )}

        {authed !== false && state === 'hover' && (
          <div className="flex h-full items-center gap-3 px-4">
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-[13px] font-semibold">{headline}</span>
              <span className="max-w-[300px] truncate text-[10px] text-white/55">
                {notification?.body ?? `今日 ${progress.done}/${progress.total} · ${progress.percent}%`}
              </span>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white/15">
                <div className="h-full rounded-full bg-emerald-400" style={{ width: `${progress.percent}%` }} />
              </div>
              <ChevronRight size={14} className="text-white/45" />
            </div>
          </div>
        )}

        {authed !== false && state === 'expanded' && (
          <div className="flex h-full items-center gap-4 px-5">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-[10px] font-bold tracking-wide text-white/45">
                {notification ? 'Verbot 提醒' : '接下来'}
              </span>
              <span className="mt-1 truncate text-[15px] font-bold">
                {notification?.title ?? nextTask?.title ?? headline}
              </span>
              <span className="mt-0.5 truncate text-[11px] text-white/55">
                {notification?.body ??
                  (nextTask
                    ? `${nextTask.time} · ${formatCountdown(timeToMinutes(nextTask.time) - nowMinutes)}`
                    : `${progress.done}/${progress.total} 已完成`)}
              </span>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  go('panel');
                }}
                className="flex items-center gap-0.5 text-[10px] font-bold text-white/60 hover:text-white"
              >
                更多 <ChevronRight size={11} />
              </button>
            </div>
          </div>
        )}

        {authed !== false && state === 'panel' && (
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between px-4 pt-2 pb-1">
              <span className="text-[12px] font-bold">
                今日 <span className="ml-1 text-[10px] font-normal text-white/45">{progress.done}/{progress.total}</span>
              </span>
              <div className="flex items-center gap-2">
                <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white/15">
                  <div className="h-full rounded-full bg-emerald-400" style={{ width: `${progress.percent}%` }} />
                </div>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    window.island?.openApp();
                  }}
                  aria-label="打开 DayMind"
                  className="rounded-md p-1 text-white/45 hover:bg-white/10 hover:text-white"
                >
                  <ExternalLink size={13} />
                </button>
              </div>
            </div>

            {notification && (
              <div className="mx-4 mb-1 flex items-start gap-2 rounded-lg border border-amber-300/20 bg-amber-300/10 px-2.5 py-1.5">
                <BellRing size={13} className="mt-0.5 shrink-0 text-amber-300" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[10px] font-bold text-amber-100">{notification.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-[9px] leading-relaxed text-white/65">
                    {notification.body}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleDismissNotification();
                  }}
                  disabled={busy}
                  className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-bold text-white/80 hover:bg-white/20 disabled:opacity-50"
                >
                  知道了
                </button>
              </div>
            )}

            <div className="grid min-h-0 flex-1 grid-cols-[1.15fr_0.85fr] gap-3 px-4">
              <div className="flex min-h-0 flex-col">
                <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1">
                  {todayTasks.length === 0 && (
                    <p className="py-4 text-center text-[11px] text-white/40">今天还没有任务</p>
                  )}
                  {todayTasks.map((task) => (
                    <div key={task.id} className="flex items-center gap-2 rounded-md px-1 py-1 hover:bg-white/5">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleToggleTask(task);
                        }}
                        aria-pressed={task.completed}
                        disabled={busy}
                        className={`grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border ${
                          task.completed
                            ? 'border-emerald-400 bg-emerald-400 text-slate-900'
                            : 'border-white/30 text-transparent hover:border-white/60'
                        }`}
                      >
                        <Check size={9} strokeWidth={3} />
                      </button>
                      <span className="w-9 shrink-0 text-[10px] tabular-nums text-white/40">{task.time}</span>
                      <span className={`truncate text-[11px] ${task.completed ? 'text-white/35 line-through' : 'text-white/85'}`}>
                        {task.title}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="mt-1 flex items-center gap-2 rounded-lg bg-white/5 px-2 py-1">
                  <Plus size={11} className="shrink-0 text-white/40" />
                  <input
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      event.stopPropagation();
                      if (event.key === 'Enter') void handleAdd();
                    }}
                    onClick={(event) => event.stopPropagation()}
                    placeholder="快速添加，回车保存"
                    aria-label="快速添加任务"
                    maxLength={80}
                    className="min-w-0 flex-1 bg-transparent text-[10px] text-white placeholder:text-white/35 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex min-h-0 flex-col border-l border-white/10 pl-3">
                <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1">
                  {habits.slice(0, 5).map((habit) => {
                    const checked = isHabitChecked(habit, today);
                    return (
                      <div key={habit.id} className="flex items-center gap-1.5 rounded-md px-1 py-1 hover:bg-white/5">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            void handleToggleHabit(habit);
                          }}
                          aria-pressed={checked}
                          disabled={busy}
                          className={`grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border ${
                            checked
                              ? 'border-emerald-400 bg-emerald-400 text-slate-900'
                              : 'border-white/30 text-transparent hover:border-white/60'
                          }`}
                        >
                          <Check size={9} strokeWidth={3} />
                        </button>
                        <span className={`truncate text-[10px] ${checked ? 'text-white/45' : 'text-white/80'}`}>
                          {habit.name}
                        </span>
                        <div className="ml-auto flex shrink-0 gap-[2px]">
                          {weekKeys.map((key) => (
                            <span
                              key={key}
                              className={`h-1 w-1 rounded-full ${habit.checks.includes(key) ? 'bg-emerald-400/80' : 'bg-white/15'}`}
                            />
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-1 flex h-6 items-end gap-1">
                  {weekBars.map((bar) => (
                    <div key={bar.key} className="flex min-w-0 flex-1 flex-col items-center gap-0.5">
                      <div className="flex h-4 w-full items-end overflow-hidden rounded-sm bg-white/10">
                        <div className="w-full rounded-sm bg-emerald-400/80" style={{ height: `${bar.percent}%` }} />
                      </div>
                      <span className="text-[8px] text-white/30">{bar.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-white/10 px-4 py-1.5">
              <span className="text-[9px] text-white/30">
                {error ?? (pending > 0 ? `还有 ${pending} 项待完成` : 'Esc 收起 · 拖动移动')}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    go('expanded');
                  }}
                  className="rounded-full border border-white/20 px-2 py-1 text-[10px] font-semibold text-white/70 hover:bg-white/10"
                >
                  收起
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
