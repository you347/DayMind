'use client';
import React from 'react';
import {
  Activity,
  Briefcase,
  CheckCircle2,
  Coffee,
  Repeat,
  Sparkles,
} from 'lucide-react';
import { TaskData } from '../types';
import { REPEAT_LABEL } from '../../lib/repeat';

const ICONS: Record<string, React.ReactNode> = {
  Briefcase: <Briefcase size={18} />,
  Sparkles: <Sparkles size={18} />,
  Coffee: <Coffee size={18} />,
  Activity: <Activity size={18} />,
};

const COLOR_MAP: Record<TaskData['color'], string> = {
  blue: 'bg-[#EFF6FF] text-[#3B82F6]',
  purple: 'bg-[#F5F3FF] text-[#8B5CF6]',
  slate: 'bg-slate-100 text-slate-500',
};

const PRIORITY_MAP: Record<NonNullable<TaskData['priority']>, string> = {
  high: 'bg-rose-50 text-rose-500',
  medium: 'bg-amber-50 text-amber-500',
  low: 'bg-slate-50 text-slate-400',
};

interface ScheduleCardProps {
  task: TaskData;
  active?: boolean;
  /** 列表中的序号，用于交错入场动画 */
  index?: number;
  onClick?: () => void;
  onToggle: () => void;
}

export default function ScheduleCard({ task, active, index = 0, onClick, onToggle }: ScheduleCardProps) {
  return (
    <div
      onClick={onClick}
      style={{
        animationDelay: `${Math.min(index, 8) * 60}ms`,
        animationFillMode: 'backwards',
      }}
      className={`flex items-center justify-between p-4 rounded-[24px] border transition-all cursor-pointer group animate-in fade-in slide-in-from-bottom-2 duration-500 hover:-translate-y-0.5 hover:shadow-md active:scale-[0.99] ${
        active
          ? 'bg-white border-blue-200 shadow-md ring-2 ring-blue-50'
          : 'bg-white/60 border-slate-100 hover:bg-white'
      }`}
    >
      <div className="flex items-center gap-4 min-w-0">
        <button
          type="button"
          aria-label={task.completed ? `取消完成：${task.title}` : `完成：${task.title}`}
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
          className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center transition-all active:scale-90 ${
            task.completed
              ? 'bg-green-500 text-white shadow-inner'
              : COLOR_MAP[task.color] ?? COLOR_MAP.blue
          }`}
        >
          {task.completed ? (
            <CheckCircle2 size={18} className="animate-in zoom-in duration-300" />
          ) : (
            ICONS[task.icon] ?? <Activity size={18} />
          )}
        </button>
        <div className={`min-w-0 ${task.completed ? 'opacity-40' : ''}`}>
          <div className="flex items-center gap-2">
            <h4
              className={`text-[15px] font-bold truncate ${
                task.completed ? 'line-through text-slate-400' : 'text-slate-700'
              }`}
            >
              {task.title}
            </h4>
            {task.priority && task.priority !== 'medium' && (
              <span
                className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full ${PRIORITY_MAP[task.priority]}`}
              >
                {task.priority === 'high' ? '重点' : '轻松'}
              </span>
            )}
            {task.repeatRule && task.repeatRule !== 'none' && (
              <span className="shrink-0 flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-500">
                <Repeat size={10} />
                {REPEAT_LABEL[task.repeatRule]}
              </span>
            )}
            {task.subtasks && task.subtasks.length > 0 && (
              <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-500">
                ☑ {task.subtasks.filter((item) => item.completed).length}/{task.subtasks.length}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 truncate">
            {task.desc}
            {task.duration ? ` · ${task.duration}` : ''}
          </p>
        </div>
      </div>
      <span className="shrink-0 text-sm font-semibold text-slate-400 ml-3">{task.time}</span>
    </div>
  );
}
