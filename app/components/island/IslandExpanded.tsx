'use client';
import React from 'react';
import { ChevronRight, Play } from 'lucide-react';
import type { FocusSession, HabitData, TaskData } from '../../types';
import {
  formatCountdown,
  timeToMinutes,
  type TaskProgress,
} from '../islandUtils';

export interface IslandExpandedProps {
  focus: FocusSession | null;
  focusClock: string;
  nextTask: TaskData | null;
  headline: string;
  nowMinutes: number;
  todayTasks: TaskData[];
  progress: TaskProgress;
  uncheckedHabits: HabitData[];
  onStartFocus: (task: { id: string; title: string }) => void;
  onToggleHabit: (habit: HabitData) => void;
  onMore: () => void;
}

/** 灵动岛「expanded」层：下一项任务摘要 + 今日待办预览 + 快捷专注/打卡 */
export default function IslandExpanded({
  focus,
  focusClock,
  nextTask,
  headline,
  nowMinutes,
  todayTasks,
  progress,
  uncheckedHabits,
  onStartFocus,
  onToggleHabit,
  onMore,
}: IslandExpandedProps) {
  return (
    <div className="flex h-full gap-4 px-5 py-3 animate-in fade-in slide-in-from-top-1 duration-150">
      <div className="flex min-w-0 flex-1 flex-col justify-center">
        <span className="text-[10px] font-bold tracking-wide text-white/45">
          {nextTask ? '接下来' : focus ? '专注中' : '今日状态'}
        </span>
        <span className="mt-1 truncate text-[15px] font-bold">
          {focus ? focus.title : nextTask ? nextTask.title : headline}
        </span>
        <span className="mt-0.5 truncate text-[11px] text-white/55">
          {focus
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
              onStartFocus({ id: nextTask.id, title: nextTask.title });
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
                  onToggleHabit(habit);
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
            onMore();
          }}
          className="flex items-center gap-0.5 text-[10px] font-bold text-white/55 hover:text-white"
        >
          更多 <ChevronRight size={11} />
        </button>
      </div>
    </div>
  );
}
