'use client';
import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Plus,
  Sparkles,
} from 'lucide-react';
import { TaskConflict, TaskData } from '../../types';
import { dateKeyOf, todayKey, toDateKey } from '../../../lib/date';
import { fetchConflicts } from '../../../lib/api';
import { useAppStore } from '../../store/useAppStore';
import RescheduleDialog from '../RescheduleDialog';
import VelocityDragGhost, {
  hideNativeDragImage,
  type DragGhostSpec,
} from '../leibox/VelocityDragGhost';

interface CalendarViewProps {
  tasks?: TaskData[];
  onToggleTask?: (id: string) => void;
}

const DAY_LABELS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const WEEK_DAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

/** 周视图时间轴：06:00–23:00，每小时 48px */
const HOUR_START = 6;
const HOUR_END = 23;
const HOUR_HEIGHT = 48;
const TIMELINE_HEIGHT = (HOUR_END - HOUR_START) * HOUR_HEIGHT;
const DAY_MINUTES = 24 * 60;

const HOUR_MARKS = Array.from({ length: HOUR_END - HOUR_START }, (_, i) => HOUR_START + i);

type ViewMode = 'month' | 'week';

function parseTimeToMinutes(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function minutesToTime(total: number): string {
  const clamped = Math.max(0, Math.min(DAY_MINUTES - 1, total));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function taskDurationMinutes(task: TaskData): number {
  if (typeof task.estimatedMinutes === 'number' && task.estimatedMinutes > 0) {
    return task.estimatedMinutes;
  }
  const raw = (task.duration ?? '').trim().toLowerCase();
  if (raw) {
    const hourMatch = /(\d+(?:\.\d+)?)\s*(?:h|hour|hours|小时)/.exec(raw);
    const minuteMatch = /(\d+)\s*(?:m|min|mins|minute|minutes|分钟)/.exec(raw);
    let total = 0;
    if (hourMatch) total += Number(hourMatch[1]) * 60;
    if (minuteMatch) total += Number(minuteMatch[1]);
    if (total > 0) return total;
  }
  return 60;
}

function formatRangeLabel(start: Date, end: Date): string {
  const startLabel = `${start.getMonth() + 1} 月 ${start.getDate()} 日`;
  const endLabel = `${end.getMonth() + 1} 月 ${end.getDate()} 日`;
  return `${startLabel} - ${endLabel}`;
}

export default function CalendarView({ tasks = [], onToggleTask }: CalendarViewProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const [monthOffset, setMonthOffset] = useState(0);
  const [weekOffset, setWeekOffset] = useState(0);
  /** 展开某一天的完整任务列表（每天只显示前 3 条，其余此前不可达） */
  const [openDay, setOpenDay] = useState<string | null>(null);
  /** 重排/冲突预检针对的日期，默认今天 */
  const [selectedDate, setSelectedDate] = useState(() => todayKey());
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [conflicts, setConflicts] = useState<TaskConflict[]>([]);
  /** 弹窗关闭后强制重新预检，避免重排结果落在旧冲突标记上 */
  const [conflictRefresh, setConflictRefresh] = useState(0);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  /** 拖拽影像（fork 自 LeiBox velocity-drag 的惯性 ghost），null 表示未在拖拽 */
  const [dragGhost, setDragGhost] = useState<DragGhostSpec | null>(null);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const openTaskEditor = useAppStore((state) => state.openTaskEditor);
  const updateTask = useAppStore((state) => state.updateTask);

  // 选中日期变化时预检冲突，失败时静默降级为空
  useEffect(() => {
    let alive = true;
    fetchConflicts(selectedDate)
      .then((data) => {
        if (alive) setConflicts(data.conflicts);
      })
      .catch(() => {
        if (alive) setConflicts([]);
      });
    return () => {
      alive = false;
    };
  }, [selectedDate, conflictRefresh]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const conflictedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const conflict of conflicts) {
      ids.add(conflict.a);
      ids.add(conflict.b);
    }
    return ids;
  }, [conflicts]);

  const now = useMemo(() => new Date(), []);
  const today = todayKey();
  const todayDate = now.getDate();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const viewDate = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const year = viewDate.getFullYear();
  const monthIndex = viewDate.getMonth();
  const monthLabel = `${year} 年 ${monthIndex + 1} 月`;

  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  // 当月 1 号是周几，决定日历首行的留白
  const leadingBlanks = new Date(year, monthIndex, 1).getDay();

  // 周视图以周一为起点
  const weekStart = useMemo(() => {
    const mondayOffset = (now.getDay() + 6) % 7;
    return new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - mondayOffset + weekOffset * 7,
    );
  }, [now, weekOffset]);
  const weekDays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) => {
        const day = new Date(weekStart);
        day.setDate(weekStart.getDate() + index);
        return day;
      }),
    [weekStart],
  );
  const weekEnd = weekDays[6];
  const weekRangeLabel = formatRangeLabel(weekStart, weekEnd);

  // 按任务日期分组；旧数据没有 date 时归入今天
  const tasksByDate = useMemo(() => {
    const fallback = todayKey();
    const grouped: Record<string, TaskData[]> = {};
    for (const task of tasks) {
      const key = task.date || fallback;
      (grouped[key] ??= []).push(task);
    }
    return grouped;
  }, [tasks]);

  const todayTasks = tasksByDate[today] ?? [];

  const goPrev = () => {
    if (viewMode === 'month') {
      const next = monthOffset - 1;
      setMonthOffset(next);
      setSelectedDate(dateKeyOf(now.getFullYear(), now.getMonth() + next, 1));
    } else {
      setWeekOffset((value) => value - 1);
    }
  };

  const goNext = () => {
    if (viewMode === 'month') {
      const next = monthOffset + 1;
      setMonthOffset(next);
      setSelectedDate(dateKeyOf(now.getFullYear(), now.getMonth() + next, 1));
    } else {
      setWeekOffset((value) => value + 1);
    }
  };

  const goToday = () => {
    setWeekOffset(0);
    setSelectedDate(today);
  };

  const moveTask = async (taskId: string, patch: { date?: string; time?: string }) => {
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;
    const nextDate = patch.date ?? task.date;
    const nextTime = patch.time ?? task.time;
    if (nextDate === task.date && nextTime === task.time) return;

    try {
      await updateTask(taskId, { date: nextDate, time: nextTime });
      setToast({ kind: 'success', text: `已改期到 ${nextDate} ${nextTime}` });
    } catch {
      setToast({ kind: 'error', text: '改期失败，已恢复原计划' });
    }
  };

  const handleTaskDragStart = (event: React.DragEvent, task: TaskData) => {
    event.dataTransfer.setData('text/plain', task.id);
    event.dataTransfer.effectAllowed = 'move';
    setDraggingId(task.id);

    // 隐藏浏览器默认的拖拽快照，改用 VelocityDragGhost 按指针速度绘制惯性影像
    hideNativeDragImage(event);
    const rect = event.currentTarget.getBoundingClientRect();
    setDragGhost({
      title: task.title,
      time: task.time,
      width: Math.min(Math.max(rect.width, 96), 220),
      height: Math.min(Math.max(rect.height, 40), 96),
    });
  };

  const handleDragEnd = () => {
    setDraggingId(null);
    setDropTarget(null);
    setDragGhost(null);
  };

  const handleMonthDrop = (event: React.DragEvent, dateKey: string) => {
    event.preventDefault();
    const taskId = event.dataTransfer.getData('text/plain');
    setDropTarget(null);
    setDragGhost(null);
    if (taskId) void moveTask(taskId, { date: dateKey });
  };

  const handleWeekDrop = (event: React.DragEvent, dateKey: string) => {
    event.preventDefault();
    const taskId = event.dataTransfer.getData('text/plain');
    setDropTarget(null);
    setDragGhost(null);
    if (!taskId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const offsetY = event.clientY - rect.top;
    const rawMinutes = HOUR_START * 60 + (offsetY / HOUR_HEIGHT) * 60;
    const snapped = Math.round(rawMinutes / 15) * 15;
    const clamped = Math.max(HOUR_START * 60, Math.min(HOUR_END * 60 - 15, snapped));
    void moveTask(taskId, { date: dateKey, time: minutesToTime(clamped) });
  };

  return (
    <div className="flex h-full min-w-0 animate-in fade-in slide-in-from-right-4 duration-700">
      {/* 拖拽惯性影像：固定在视口上跟随指针，不受容器滚动影响 */}
      <VelocityDragGhost spec={dragGhost} />
      <div className="flex-1 min-w-0 p-3 sm:p-6 lg:p-8 overflow-y-auto scrollbar-hide">
        <header className="flex flex-wrap justify-between items-center gap-4 mb-8 max-md:gap-2 max-md:mb-4">
          <div className="flex items-center gap-4 max-md:min-w-0 max-md:flex-1 max-md:flex-wrap max-md:gap-2">
            <button
              type="button"
              aria-label={viewMode === 'month' ? '上个月' : '上一周'}
              onClick={goPrev}
              className="p-2 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[var(--ink-muted)] hover:text-[var(--accent)] transition-colors max-md:inline-flex max-md:min-h-11 max-md:min-w-11 max-md:items-center max-md:justify-center"
            >
              <ChevronLeft size={18} />
            </button>
            <div className="max-md:min-w-0">
              <h2 className="text-3xl font-extrabold text-[var(--ink-strong)] max-md:text-lg max-md:leading-snug">
                {viewMode === 'month' ? monthLabel : weekRangeLabel}
              </h2>
              <p className="text-[var(--ink-muted)] text-sm mt-1 font-medium max-md:text-xs">
                {viewMode === 'month' ? '按日期查看你已生成的所有计划' : '拖动任务卡片即可改期与改时间'}
              </p>
            </div>
            <button
              type="button"
              aria-label={viewMode === 'month' ? '下个月' : '下一周'}
              onClick={goNext}
              className="p-2 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[var(--ink-muted)] hover:text-[var(--accent)] transition-colors max-md:inline-flex max-md:min-h-11 max-md:min-w-11 max-md:items-center max-md:justify-center"
            >
              <ChevronRight size={18} />
            </button>
            {viewMode === 'week' && (
              <button
                type="button"
                onClick={goToday}
                className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs font-bold text-[var(--ink-body)] transition-colors hover:text-[var(--accent)] max-md:min-h-11 max-md:px-4"
              >
                今天
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 max-md:w-full max-md:flex-wrap max-md:gap-2">
            <button
              type="button"
              aria-label={`重新安排 ${selectedDate} 的任务${
                conflicts.length > 0 ? `，发现 ${conflicts.length} 处时间冲突` : ''
              }`}
              onClick={() => setRescheduleOpen(true)}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs font-bold text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)] max-md:min-h-11 max-md:text-sm"
            >
              <Sparkles size={14} aria-hidden="true" />
              <span>重新安排</span>
              {conflicts.length > 0 && (
                <span className="flex items-center gap-0.5 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-500">
                  <AlertTriangle size={9} aria-hidden="true" />
                  {conflicts.length} 处冲突
                </span>
              )}
            </button>
            <div className="flex overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
              <button
                type="button"
                aria-pressed={viewMode === 'month'}
                onClick={() => setViewMode('month')}
                className={`flex items-center gap-1 px-3 py-2 text-xs font-bold transition-colors max-md:min-h-11 max-md:px-4 ${
                  viewMode === 'month'
                    ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--accent)]'
                }`}
              >
                <CalendarDays size={13} aria-hidden="true" />
                <span>月</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'week'}
                onClick={() => setViewMode('week')}
                className={`flex items-center gap-1 px-3 py-2 text-xs font-bold transition-colors max-md:min-h-11 max-md:px-4 ${
                  viewMode === 'week'
                    ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--accent)]'
                }`}
              >
                <CalendarRange size={13} aria-hidden="true" />
                <span>周</span>
              </button>
            </div>
          </div>
        </header>

        {viewMode === 'month' ? (
          <div className="min-w-0 bg-[var(--surface)] backdrop-blur-2xl border border-[var(--line)] rounded-[24px] sm:rounded-[40px] p-3 sm:p-6 lg:p-8 shadow-sm max-md:p-2">
            <div className="grid grid-cols-7 gap-1 sm:gap-4 mb-4 max-md:mb-2">
              {DAY_LABELS.map((label) => (
                <div
                  key={label}
                  className="text-center text-[10px] font-black text-[var(--ink-muted)] tracking-widest"
                >
                  {label}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 auto-rows-[144px] gap-1 sm:gap-2 max-md:auto-rows-[104px] max-md:gap-1">
              {Array.from({ length: leadingBlanks }, (_, index) => (
                <div key={`blank-${index}`} aria-hidden="true" />
              ))}

              {Array.from({ length: daysInMonth }, (_, index) => {
                const day = index + 1;
                const key = dateKeyOf(year, monthIndex, day);
                const isToday = key === today;
                const dayTasks = tasksByDate[key] ?? [];
                const isRightEdge = (leadingBlanks + index) % 7 >= 5;
                const placeDetailsAbove = leadingBlanks + index >= 28;
                const isDropTarget = dropTarget === key;

                return (
                  <div
                    key={key}
                    onDragOver={(event) => {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'move';
                      setDropTarget(key);
                    }}
                    onDragLeave={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                        setDropTarget((value) => (value === key ? null : value));
                      }
                    }}
                    onDrop={(event) => handleMonthDrop(event, key)}
                    className={`relative min-w-0 p-2 sm:p-3 rounded-[24px] border transition-all max-md:p-1 max-md:rounded-lg ${
                      isDropTarget
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : isToday
                          ? 'border-transparent bg-[var(--surface-strong)] shadow-md ring-1 ring-blue-500/10'
                          : 'border-transparent'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedDate(key)}
                      aria-pressed={key === selectedDate}
                      aria-label={`选择 ${monthIndex + 1} 月 ${day} 日${
                        key === selectedDate ? '（当前选择）' : ''
                      }`}
                      className={`-mx-1 rounded-lg px-1 text-sm font-bold transition-colors max-md:mx-auto max-md:flex max-md:min-h-11 max-md:w-full max-md:items-center max-md:justify-center ${
                        key === selectedDate
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : isToday
                            ? 'text-[var(--accent)]'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink-body)]'
                      }`}
                    >
                      {day}
                    </button>

                    <div className="mt-2 min-w-0 space-y-1 max-md:hidden">
                      {dayTasks.slice(0, 3).map((task) => (
                        <button
                          type="button"
                          draggable
                          onDragStart={(event) => handleTaskDragStart(event, task)}
                          onDragEnd={handleDragEnd}
                          key={task.id}
                          aria-label={`编辑任务：${task.title}，${task.time}${
                            conflictedIds.has(task.id) ? '，与其它任务时间重叠' : ''
                          }`}
                          onClick={() => openTaskEditor({ taskId: task.id })}
                          className={`group/task relative flex h-5 w-full min-w-0 cursor-grab items-center rounded-md px-1.5 text-left text-[10px] font-bold leading-4 transition-colors hover:z-50 focus-visible:z-50 active:cursor-grabbing ${
                            conflictedIds.has(task.id)
                              ? 'border border-rose-200'
                              : 'border border-transparent'
                          } ${
                            task.completed
                              ? 'bg-green-50 text-green-600 hover:bg-green-100'
                              : 'bg-[var(--accent-soft)] text-[var(--accent)] hover:brightness-95'
                          } ${draggingId === task.id ? 'opacity-40' : ''}`}
                        >
                          {conflictedIds.has(task.id) && (
                            <AlertTriangle
                              size={10}
                              aria-hidden="true"
                              className="mr-0.5 shrink-0 text-rose-500"
                            />
                          )}
                          <span
                            className={`min-w-0 flex-1 truncate ${
                              task.completed ? 'line-through' : ''
                            }`}
                          >
                            {task.title}
                          </span>
                          <span
                            aria-hidden="true"
                            className={`pointer-events-none invisible absolute ${
                              isRightEdge ? 'right-0' : 'left-0'
                            } ${
                              placeDetailsAbove
                                ? 'bottom-[calc(100%+6px)]'
                                : 'top-[calc(100%+6px)]'
                            } z-50 block w-56 rounded-2xl border border-[var(--line)] bg-[var(--surface-strong)] p-3 text-left font-medium normal-case shadow-xl shadow-slate-200/60 opacity-0 transition-opacity duration-150 group-hover/task:visible group-hover/task:opacity-100 group-focus-visible/task:visible group-focus-visible/task:opacity-100`}
                          >
                            <span className="block whitespace-normal break-words text-sm font-bold leading-5 text-[var(--ink-strong)]">
                              {task.title}
                            </span>
                            <span className="mt-1 block text-[11px] font-bold text-[var(--accent)] tabular-nums">
                              {task.time}
                              {task.duration ? ` · ${task.duration}` : ''}
                              {task.completed ? ' · 已完成' : ''}
                            </span>
                            {task.desc && (
                              <span className="mt-1.5 block whitespace-normal break-words text-xs font-normal leading-5 text-[var(--ink-muted)]">
                                {task.desc}
                              </span>
                            )}
                            {task.location && (
                              <span className="mt-1 block whitespace-normal break-words text-[11px] font-normal text-[var(--ink-muted)]">
                                地点：{task.location}
                              </span>
                            )}
                          </span>
                        </button>
                      ))}
                      {dayTasks.length > 3 && (
                        <button
                          type="button"
                          aria-expanded={openDay === key}
                          aria-label={`展开 ${day} 日其余 ${dayTasks.length - 3} 个任务`}
                          onClick={() => setOpenDay(openDay === key ? null : key)}
                          className="flex h-5 w-full items-center whitespace-nowrap rounded text-left pl-1 text-[10px] font-bold text-[var(--ink-muted)] hover:text-[var(--accent)]"
                        >
                          +{dayTasks.length - 3} 项
                        </button>
                      )}
                    </div>

                    {dayTasks.length > 0 && (
                      <button
                        type="button"
                        aria-expanded={openDay === key}
                        aria-label={`查看 ${monthIndex + 1} 月 ${day} 日 ${dayTasks.length} 个任务`}
                        onClick={() => setOpenDay(openDay === key ? null : key)}
                        className="mt-1 flex min-h-11 w-full flex-col items-center justify-center gap-1 rounded-md md:hidden"
                      >
                        <span className="flex items-center gap-0.5">
                          {dayTasks.slice(0, 4).map((task) => (
                            <span
                              key={task.id}
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 rounded-full ${
                                task.completed ? 'bg-green-500' : 'bg-[var(--accent)]'
                              }`}
                            />
                          ))}
                        </span>
                        {dayTasks.length > 4 && (
                          <span className="text-[9px] font-bold text-[var(--ink-muted)]">
                            +{dayTasks.length - 4}
                          </span>
                        )}
                      </button>
                    )}

                    {openDay === key && (
                      <div
                        className={`absolute ${isRightEdge ? 'right-2' : 'left-2'} ${
                          placeDetailsAbove ? 'bottom-full mb-1' : 'top-full -mt-1'
                        } z-40 w-64 max-w-[calc(100vw-2rem)] bg-[var(--surface-strong)] rounded-xl border border-[var(--line)] shadow-xl p-1.5 max-h-48 overflow-y-auto space-y-1 max-md:fixed max-md:inset-x-4 max-md:right-4 max-md:left-4 max-md:top-1/2 max-md:bottom-auto max-md:mt-0 max-md:mb-0 max-md:w-auto max-md:max-w-none max-md:-translate-y-1/2 max-md:z-[45]`}
                      >
                        {dayTasks.map((task) => (
                          <button
                            type="button"
                            key={task.id}
                            title={`${task.time} ${task.title}${task.desc ? `\n${task.desc}` : ''}`}
                            onClick={() => {
                              setOpenDay(null);
                              openTaskEditor({ taskId: task.id });
                            }}
                            className={`flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] font-bold transition-colors hover:bg-[var(--accent-soft)] ${
                              task.completed ? 'text-[var(--ink-muted)]' : 'text-[var(--ink-body)]'
                            }`}
                          >
                            <span className="shrink-0 text-[var(--ink-muted)] tabular-nums">
                              {task.time}
                            </span>
                            <span className={`min-w-0 flex-1 truncate ${task.completed ? 'line-through' : ''}`}>
                              {task.title}
                            </span>
                            {conflictedIds.has(task.id) && (
                              <AlertTriangle
                                size={11}
                                aria-hidden="true"
                                className="shrink-0 text-rose-500"
                              />
                            )}
                          </button>
                        ))}
                      </div>
                    )}

                    {isToday && (
                      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-1 bg-[var(--accent)] rounded-b-full" />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <WeekTimeline
            weekDays={weekDays}
            tasksByDate={tasksByDate}
            todayKeyValue={today}
            conflictedIds={conflictedIds}
            draggingId={draggingId}
            dropTarget={dropTarget}
            nowMinutes={nowMinutes}
            onDrop={handleWeekDrop}
            onDragLeaveColumn={(key) =>
              setDropTarget((value) => (value === key ? null : value))
            }
            onDragOverColumn={(key) => setDropTarget(key)}
            onTaskDragStart={handleTaskDragStart}
            onDragEnd={handleDragEnd}
            onTaskClick={(id) => openTaskEditor({ taskId: id })}
          />
        )}

        <button
          type="button"
          onClick={() => openTaskEditor({ defaultDate: viewMode === 'week' ? toDateKey(weekStart) : today })}
          className="mt-8 bg-[var(--accent)] hover:brightness-110 text-[var(--on-accent)] font-bold py-3 px-8 rounded-2xl flex items-center gap-2 transition-all shadow-lg shadow-blue-200"
        >
          <Plus size={18} />
          <span>新建任务</span>
        </button>
      </div>

      <aside className="hidden xl:flex w-[320px] bg-[var(--surface-soft)] backdrop-blur-xl border-l border-[var(--line)] p-6 flex-col gap-6 overflow-y-auto scrollbar-hide">
        <div>
          <h3 className="text-xl font-black text-[var(--ink-strong)]">
            {todayDate} 日 · 今天
          </h3>
          <p className="text-xs text-[var(--ink-muted)] font-bold uppercase mt-1">
            今天 {todayTasks.length} 个任务
          </p>
        </div>

        <div className="bg-[var(--surface-strong)] p-5 rounded-3xl border border-[var(--line)] shadow-sm relative overflow-hidden group">
          <div className="flex gap-3 relative z-10">
            <div className="shrink-0 w-8 h-8 bg-[var(--accent)] rounded-full flex items-center justify-center text-[var(--on-accent)]">
              <Info size={16} />
            </div>
            <p className="text-[11px] text-[var(--ink-body)] leading-relaxed italic">
              {todayTasks.length > 0
                ? '今日计划已就绪，一次只专注一件事，别忘了中途休息。'
                : '今天还没有安排，可以和 DayMind 聊聊，让它帮你排一份计划。'}
            </p>
          </div>
          <div className="absolute top-0 right-0 w-24 h-24 bg-[var(--accent-soft)] rounded-full -mr-10 -mt-10 group-hover:scale-110 transition-transform" />
        </div>

        <div className="space-y-0">
          {todayTasks.length > 0 ? (
            todayTasks.map((task, index) => (
              <div key={task.id} className="flex gap-4">
                <div className="flex flex-col items-center">
                  <div
                    className={`w-2 h-2 rounded-full ${
                      task.completed ? 'bg-green-500' : 'bg-[var(--accent)]'
                    }`}
                  />
                  {index !== todayTasks.length - 1 && (
                    <div className="w-[2px] h-full bg-[var(--line)] min-h-[40px]" />
                  )}
                </div>
                <div className="pb-4 w-full">
                  <p
                    className={`text-[10px] font-black uppercase tracking-tighter ${
                      task.completed ? 'text-green-500' : 'text-[var(--accent)]'
                    }`}
                  >
                    {task.time} {task.duration && `(${task.duration})`}
                  </p>
                  <div
                    className={`mt-2 p-4 bg-[var(--surface-strong)] rounded-2xl border shadow-sm transition-all ${
                      conflictedIds.has(task.id)
                        ? 'border-rose-200'
                        : task.completed
                          ? 'border-green-100 opacity-60'
                          : 'border-[var(--line)]'
                    }`}
                  >
                    <p
                      className={`text-sm font-bold ${
                        task.completed ? 'text-[var(--ink-muted)] line-through' : 'text-[var(--ink-body)]'
                      }`}
                    >
                      {task.title}
                    </p>
                    {conflictedIds.has(task.id) && (
                      <p className="mt-1 flex items-center gap-1 text-[10px] font-bold text-rose-500">
                        <AlertTriangle size={10} aria-hidden="true" />
                        与其它任务时间重叠
                      </p>
                    )}
                    <p className="text-[10px] text-[var(--ink-muted)] mt-1">{task.desc}</p>
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="text-center py-8 text-[var(--ink-muted)] text-sm">今天还没有安排。</div>
          )}
        </div>

        <div className="mt-auto bg-[var(--surface)] rounded-[32px] p-6 border border-[var(--line)]">
          <div className="flex justify-between items-center mb-4">
            <h4 className="font-bold text-[var(--ink-body)] text-sm">今日待办</h4>
            <button
              type="button"
              aria-label="新建今日任务"
              onClick={() => openTaskEditor({ defaultDate: today })}
              className="p-1 rounded-lg text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors"
            >
              <Plus size={14} />
            </button>
          </div>
          <ul className="space-y-3">
            {todayTasks.length > 0 ? (
              todayTasks.map((task) => (
                <TodoItem
                  key={task.id}
                  label={task.title}
                  checked={task.completed}
                  onToggle={onToggleTask ? () => onToggleTask(task.id) : undefined}
                />
              ))
            ) : (
              <li className="text-xs text-[var(--ink-muted)]">暂无可勾选任务</li>
            )}
          </ul>
        </div>
      </aside>

      {rescheduleOpen && (
        <RescheduleDialog
          date={selectedDate}
          onClose={() => {
            setRescheduleOpen(false);
            setConflictRefresh((value) => value + 1);
          }}
        />
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold text-[var(--on-accent)] shadow-xl animate-in slide-in-from-bottom-2 ${
            toast.kind === 'error' ? 'bg-rose-500' : 'bg-emerald-500'
          }`}
        >
          {toast.kind === 'error' ? (
            <AlertTriangle size={16} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={16} aria-hidden="true" />
          )}
          {toast.text}
        </div>
      )}
    </div>
  );
}

interface WeekTimelineProps {
  weekDays: Date[];
  tasksByDate: Record<string, TaskData[]>;
  todayKeyValue: string;
  conflictedIds: Set<string>;
  draggingId: string | null;
  dropTarget: string | null;
  nowMinutes: number;
  onDrop: (event: React.DragEvent, dateKey: string) => void;
  onDragOverColumn: (dateKey: string) => void;
  onDragLeaveColumn: (dateKey: string) => void;
  onTaskDragStart: (event: React.DragEvent, task: TaskData) => void;
  onDragEnd: () => void;
  onTaskClick: (id: string) => void;
}

function WeekTimeline({
  weekDays,
  tasksByDate,
  todayKeyValue,
  conflictedIds,
  draggingId,
  dropTarget,
  nowMinutes,
  onDrop,
  onDragOverColumn,
  onDragLeaveColumn,
  onTaskDragStart,
  onDragEnd,
  onTaskClick,
}: WeekTimelineProps) {
  return (
    <div className="bg-[var(--surface)] backdrop-blur-2xl border border-[var(--line)] rounded-[24px] sm:rounded-[40px] p-3 sm:p-6 shadow-sm max-md:p-2">
      <div className="overflow-x-auto md:overflow-visible">
      <div className="min-w-[600px] md:min-w-0">
      <div className="flex">
        <div className="w-10 sm:w-12 shrink-0" aria-hidden="true" />
        <div className="grid flex-1 grid-cols-7 gap-1 sm:gap-2">
          {weekDays.map((day, index) => {
            const key = toDateKey(day);
            const isToday = key === todayKeyValue;
            return (
              <div
                key={`head-${key}`}
                className={`rounded-xl px-1 py-2 text-center ${
                  isToday ? 'bg-[var(--accent-soft)]' : ''
                }`}
              >
                <p className="text-[10px] font-black tracking-widest text-[var(--ink-muted)]">
                  {WEEK_DAY_LABELS[index]}
                </p>
                <p
                  className={`mt-0.5 text-lg font-extrabold tabular-nums ${
                    isToday ? 'text-[var(--accent)]' : 'text-[var(--ink-body)]'
                  }`}
                >
                  {day.getDate()}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-2 flex">
        <div className="w-10 sm:w-12 shrink-0 relative" style={{ height: TIMELINE_HEIGHT }}>
          {HOUR_MARKS.map((hour) => (
            <div
              key={`label-${hour}`}
              className="absolute right-1 -translate-y-1/2 text-[10px] font-bold tabular-nums text-[var(--ink-muted)]"
              style={{ top: (hour - HOUR_START) * HOUR_HEIGHT }}
            >
              {String(hour).padStart(2, '0')}:00
            </div>
          ))}
        </div>

        <div className="grid flex-1 grid-cols-7 gap-1 sm:gap-2">
          {weekDays.map((day) => {
            const key = toDateKey(day);
            const dayTasks = tasksByDate[key] ?? [];
            const isToday = key === todayKeyValue;
            const isDropTarget = dropTarget === key;

            return (
              <div
                key={`col-${key}`}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                  onDragOverColumn(key);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                    onDragLeaveColumn(key);
                  }
                }}
                onDrop={(event) => onDrop(event, key)}
                className={`relative rounded-xl border transition-colors ${
                  isDropTarget
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : isToday
                      ? 'border-[var(--line)] bg-[var(--surface-strong)]'
                      : 'border-[var(--line)] bg-[var(--surface)]'
                }`}
                style={{ height: TIMELINE_HEIGHT }}
              >
                {HOUR_MARKS.map((hour) => (
                  <div
                    key={`line-${key}-${hour}`}
                    className="absolute left-0 right-0 border-t border-[var(--line)]"
                    style={{ top: (hour - HOUR_START) * HOUR_HEIGHT }}
                  />
                ))}

                {isToday && nowMinutes >= HOUR_START * 60 && nowMinutes < HOUR_END * 60 && (
                  <div
                    className="absolute left-0 right-0 z-20 border-t-2 border-rose-400"
                    style={{ top: ((nowMinutes - HOUR_START * 60) / 60) * HOUR_HEIGHT }}
                  >
                    <span className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-rose-400" />
                  </div>
                )}

                {dayTasks.map((task) => {
                  const start = parseTimeToMinutes(task.time) ?? 9 * 60;
                  const duration = taskDurationMinutes(task);
                  const rawTop = ((start - HOUR_START * 60) / 60) * HOUR_HEIGHT;
                  const rawHeight = (duration / 60) * HOUR_HEIGHT;
                  const top = Math.max(0, Math.min(TIMELINE_HEIGHT - 20, rawTop));
                  const height = Math.max(20, Math.min(TIMELINE_HEIGHT - top, rawHeight - 2));
                  const conflicted = conflictedIds.has(task.id);

                  return (
                    <button
                      type="button"
                      key={task.id}
                      draggable
                      onDragStart={(event) => onTaskDragStart(event, task)}
                      onDragEnd={onDragEnd}
                      onClick={() => onTaskClick(task.id)}
                      title={`${task.time} ${task.title}${task.desc ? `\n${task.desc}` : ''}`}
                      className={`absolute left-1 right-1 z-10 flex cursor-grab flex-col overflow-hidden rounded-lg border px-1.5 py-1 text-left transition-all active:cursor-grabbing ${
                        conflicted ? 'border-rose-300' : 'border-transparent'
                      } ${
                        task.completed
                          ? 'bg-green-50 text-green-700'
                          : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      } ${draggingId === task.id ? 'opacity-40' : 'hover:brightness-95'}`}
                      style={{ top, height }}
                    >
                      <span className="flex min-w-0 items-center gap-0.5 text-[10px] font-bold leading-4">
                        {conflicted && (
                          <AlertTriangle size={10} aria-hidden="true" className="shrink-0 text-rose-500" />
                        )}
                        <span className={`min-w-0 flex-1 truncate ${task.completed ? 'line-through' : ''}`}>
                          {task.title}
                        </span>
                      </span>
                      <span className="text-[9px] font-semibold leading-3 opacity-80 tabular-nums">
                        {task.time}
                        {task.duration ? ` · ${task.duration}` : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      </div>
      </div>
    </div>
  );
}

function TodoItem({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle?: () => void;
}) {
  const content = (
    <>
      <div
        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all shrink-0 ${
          checked
            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]'
            : 'border-[var(--line)] group-hover:border-[var(--accent)]'
        }`}
      >
        {checked && <CheckCircle2 size={12} />}
      </div>
      <span
        className={`text-xs font-medium truncate ${
          checked ? 'text-[var(--ink-muted)] line-through' : 'text-[var(--ink-body)]'
        }`}
      >
        {label}
      </span>
    </>
  );

  if (!onToggle) {
    return <li className="flex items-center gap-3">{content}</li>;
  }

  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center gap-3 group text-left cursor-pointer"
      >
        {content}
      </button>
    </li>
  );
}
