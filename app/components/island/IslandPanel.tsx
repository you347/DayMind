'use client';
import React from 'react';
import { Check, Clock3, Lock, Plus, Sparkles, Square, Unlock } from 'lucide-react';
import type { FocusSession, HabitData, TaskData } from '../../types';
import {
  isHabitChecked,
  nextSlotTime,
  type TaskProgress,
  type WeekBar,
} from '../islandUtils';

export interface IslandPanelProps {
  today: string;
  progress: TaskProgress;
  locked: boolean;
  onToggleLock: () => void;
  todayTasks: TaskData[];
  onToggleTask: (taskId: string) => void;
  draft: string;
  onDraftChange: (value: string) => void;
  onAdd: () => void;
  now: Date | null;
  habits: HabitData[];
  habitBusy: string | null;
  onToggleHabit: (habit: HabitData) => void;
  weekKeys: string[];
  weekBars: WeekBar[];
  weekDone: number;
  weekTotal: number;
  focus: FocusSession | null;
  focusClock: string;
  onStopFocus: () => void;
  error: string | null;
  onAskAi: () => void;
  onOpenToday: () => void;
  onCollapse: () => void;
}

/** 灵动岛「panel」层：今日任务、习惯打卡、近 7 天完成度、专注与快捷入口 */
export default function IslandPanel({
  today,
  progress,
  locked,
  onToggleLock,
  todayTasks,
  onToggleTask,
  draft,
  onDraftChange,
  onAdd,
  now,
  habits,
  habitBusy,
  onToggleHabit,
  weekKeys,
  weekBars,
  weekDone,
  weekTotal,
  focus,
  focusClock,
  onStopFocus,
  error,
  onAskAi,
  onOpenToday,
  onCollapse,
}: IslandPanelProps) {
  return (
    <div className="flex h-full flex-col animate-in fade-in duration-150">
      <div className="flex items-center justify-between px-5 pt-3 pb-2">
        <div className="flex items-baseline gap-2">
          <span className="text-[13px] font-bold">今日</span>
          <span className="text-[11px] text-white/45">
            {today.slice(5).replace('-', '月')}日 · 完成 {progress.done}/{progress.total}
          </span>
        </div>
        <div className="flex items-center gap-3">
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
              onToggleLock();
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
                    onToggleTask(task.id);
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
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === 'Enter') onAdd();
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
                      onToggleHabit(habit);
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
                  onStopFocus();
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
              onAskAi();
            }}
            className="flex items-center gap-1 rounded-full border border-white/20 px-3 py-1.5 text-[11px] font-semibold text-white/80 hover:bg-white/10"
          >
            <Sparkles size={11} /> 问 AI
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onOpenToday();
            }}
            className="rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-slate-900 hover:bg-white/90"
          >
            打开今日计划
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onCollapse();
            }}
            className="rounded-full border border-white/20 px-3 py-1.5 text-[11px] font-semibold text-white/70 hover:bg-white/10"
          >
            收起
          </button>
        </div>
      </div>
    </div>
  );
}
