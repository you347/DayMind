'use client';
import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  Coffee,
  Pencil,
  Repeat,
  Sparkles,
} from 'lucide-react';
import { TaskData } from '../types';
import { REPEAT_LABEL } from '../../lib/repeat';
import StackedTaskMeta from './leibox/StackedTaskMeta';

const ICONS: Record<string, React.ReactNode> = {
  Briefcase: <Briefcase size={18} />,
  Sparkles: <Sparkles size={18} />,
  Coffee: <Coffee size={18} />,
  Activity: <Activity size={18} />,
};

const COLOR_MAP: Record<TaskData['color'], string> = {
  blue: 'bg-[var(--accent-soft)] text-[var(--accent)]',
  purple: 'bg-[var(--purple-soft)] text-[var(--purple)]',
  slate: 'bg-slate-100 text-slate-500',
};

interface ScheduleCardProps {
  task: TaskData;
  active?: boolean;
  /** 列表中的序号，用于交错入场动画 */
  index?: number;
  onClick?: () => void;
  /** 直接打开编辑弹窗；不依赖右侧详情面板，任何宽度都能改/删 */
  onEdit?: () => void;
  onToggle: () => void;
  /** 与同日其它任务时间重叠；不传时与旧行为完全一致 */
  conflict?: boolean;
}

export default function ScheduleCard({
  task,
  active,
  index = 0,
  onClick,
  onEdit,
  onToggle,
  conflict = false,
}: ScheduleCardProps) {
  /**
   * 触屏专用：没有 hover，用单击切换标签展开。
   * null = 未手动切换（跟随 hover/focus），true/false = 用户显式指定。
   */
  const [metaOverride, setMetaOverride] = useState<boolean | null>(null);
  const metaState = metaOverride === null ? 'auto' : metaOverride ? 'open' : 'closed';
  const hasCollapsibleTags =
    (task.repeatRule != null && task.repeatRule !== 'none') ||
    (task.subtasks?.length ?? 0) > 0;

  return (
    <div
      style={{
        animationDelay: `${Math.min(index, 4) * 35}ms`,
        animationFillMode: 'backwards',
      }}
      className={`group flex items-center gap-2 rounded-[24px] border p-3.5 animate-in fade-in slide-in-from-bottom-1 duration-200 transition-[background-color,border-color,box-shadow,transform] hover:-translate-y-0.5 hover:shadow-md ${
        active
          ? 'bg-white border-blue-200 shadow-md ring-2 ring-blue-50'
          : `bg-white/60 hover:bg-white ${conflict ? 'border-rose-200' : 'border-slate-100'}`
      }`}
    >
      <button
        type="button"
        aria-label={task.completed ? `取消完成：${task.title}` : `完成：${task.title}`}
        onClick={onToggle}
        className={`w-11 h-11 md:w-10 md:h-10 shrink-0 rounded-full flex items-center justify-center transition-[transform,background-color,box-shadow] duration-200 active:scale-95 ${
          task.completed
            ? 'bg-green-500 text-[var(--on-accent)] shadow-inner'
            : COLOR_MAP[task.color] ?? COLOR_MAP.blue
        }`}
      >
        {task.completed ? (
          <CheckCircle2 size={18} className="animate-in zoom-in duration-300" />
        ) : (
          ICONS[task.icon] ?? <Activity size={18} />
        )}
      </button>

      {/* 详情入口做成真实 button，卡片此前是 div+onClick，键盘完全无法打开 */}
      <button
        type="button"
        onClick={onClick}
        aria-label={`查看任务详情：${task.title}（${task.time}）${
          conflict ? '，与其它任务时间重叠' : ''
        }`}
        className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-[16px] text-left transition-transform active:scale-[0.99] max-md:min-h-11"
      >
        <span className={`flex min-w-0 flex-col gap-0.5 ${task.completed ? 'opacity-40' : ''}`}>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span
              className={`min-w-0 flex-1 truncate text-[15px] font-extrabold md:min-w-[5.5rem] ${
                task.completed ? 'line-through text-slate-400' : 'text-slate-700'
              }`}
            >
              {task.title}
            </span>
            {/* 元数据标签叠放：默认收拢给标题让位，悬停/聚焦整行时向左展开 */}
            <StackedTaskMeta
              state={metaState}
              tags={[
                ...(task.repeatRule && task.repeatRule !== 'none'
                  ? [
                      {
                        key: 'repeat',
                        label: REPEAT_LABEL[task.repeatRule],
                        icon: Repeat,
                        tone: 'info' as const,
                      },
                    ]
                  : []),
                ...(task.subtasks && task.subtasks.length > 0
                  ? [
                      {
                        key: 'subtasks',
                        label: `☑ ${task.subtasks.filter((item) => item.completed).length}/${task.subtasks.length}`,
                        tone: 'info' as const,
                      },
                    ]
                  : []),
                ...(task.priority === 'high'
                  ? [{ key: 'priority', label: '重点', tone: 'danger' as const, pinned: true }]
                  : task.priority === 'low'
                    ? [{ key: 'priority', label: '轻松', tone: 'muted' as const, pinned: true }]
                    : []),
                ...(conflict
                  ? [
                      {
                        key: 'conflict',
                        label: '时间冲突',
                        icon: AlertTriangle,
                        tone: 'danger' as const,
                        pinned: true,
                      },
                    ]
                  : []),
              ]}
            />
          </span>
          <span className="truncate text-xs leading-5 text-slate-400">
            {task.desc}
            {task.duration ? ` · ${task.duration}` : ''}
          </span>
        </span>
        <span className="shrink-0 ml-1 text-[13px] font-extrabold text-slate-600 tabular-nums">
          {task.time}
        </span>
      </button>

      {/* 触屏专用展开按钮：桌面端由 hover/focus 展开，这里用 CSS 隐藏 */}
      {hasCollapsibleTags && (
        <button
          type="button"
          onClick={() => setMetaOverride((value) => value !== true)}
          aria-label={metaOverride === true ? `收起标签：${task.title}` : `展开标签：${task.title}`}
          aria-expanded={metaOverride === true}
          className="dm-meta-toggle shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:text-[var(--accent)] max-md:flex max-md:min-h-11 max-md:min-w-11 max-md:items-center max-md:justify-center"
        >
          <ChevronDown
            size={14}
            aria-hidden="true"
            className="transition-transform duration-200"
            style={{ transform: metaOverride === true ? 'rotate(180deg)' : 'rotate(0deg)' }}
          />
        </button>
      )}

      {onEdit && (
        <button
          type="button"
          onClick={onEdit}
          aria-label={`编辑任务：${task.title}`}
          title="编辑任务"
          className="shrink-0 p-2 rounded-xl text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 max-md:flex max-md:min-h-11 max-md:min-w-11 max-md:items-center max-md:justify-center"
        >
          <Pencil size={15} />
        </button>
      )}
    </div>
  );
}
