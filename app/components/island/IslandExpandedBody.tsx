'use client';
import { ChevronRight, Check, Play, Plus, Square } from 'lucide-react';
import type { HabitData, NotificationData, TaskData } from '../../types';
import type { IslandActivity, TaskProgress } from '../islandUtils';
import { IslandHero } from './IslandHero';
import { IslandButton } from './IslandParts';

interface IslandExpandedBodyProps {
  activity: IslandActivity;
  /** 事项卡里「下一项」的完整倒计时 */
  countdown: string | null;
  /** 事项对应的任务：完成、开始专注都作用于它 */
  task: TaskData | null;
  /** 今日尚未完成的任务，按时间排序 */
  upcoming: TaskData[];
  /** 列表为空时的说明 */
  emptyHint: string;
  progress: TaskProgress;
  /** 今日还没打卡的习惯 */
  habits: HabitData[];
  habitBusy: string | null;
  notification: NotificationData | null;
  dismissing: boolean;
  /** 专注剩余时间的比例 */
  focusProgress: number;
  onComplete: (task: TaskData) => void;
  onStartFocus: (task: TaskData) => void;
  onStopFocus: () => void;
  onToggleHabit: (habit: HabitData) => void;
  onDismissNotification: () => void;
  onOpenPanel: () => void;
  onAddTask: () => void;
}

const HIGH_PRIORITY = '#FF453A';

/** 点击后展开的内容：左边是可以直接操作的事项卡，右边是接下来的任务与习惯打卡 */
export function IslandExpandedBody({
  activity,
  countdown,
  task,
  upcoming,
  emptyHint,
  progress,
  habits,
  habitBusy,
  notification,
  dismissing,
  focusProgress,
  onComplete,
  onStartFocus,
  onStopFocus,
  onToggleHabit,
  onDismissNotification,
  onOpenPanel,
  onAddTask,
}: IslandExpandedBodyProps) {
  let actions = null;
  if (activity.kind === 'next' || activity.kind === 'due') {
    if (task) {
      actions = (
        <>
          <IslandButton
            aria-label={`完成 ${task.title}`}
            icon={<Check size={14} strokeWidth={2.75} />}
            onClick={() => onComplete(task)}
          >
            完成
          </IslandButton>
          <IslandButton
            tone="focus"
            icon={<Play size={12} fill="currentColor" />}
            onClick={() => onStartFocus(task)}
          >
            专注 25 分钟
          </IslandButton>
        </>
      );
    }
  } else if (activity.kind === 'focus') {
    actions = (
      <IslandButton tone="quiet" icon={<Square size={10} fill="currentColor" />} onClick={onStopFocus}>
        结束专注
      </IslandButton>
    );
  } else if (activity.kind === 'notification') {
    actions = (
      <IslandButton onClick={onDismissNotification} disabled={dismissing}>
        知道了
      </IslandButton>
    );
  } else if (activity.kind === 'pending') {
    actions = (
      <IslandButton tone="quiet" onClick={onOpenPanel}>
        查看任务 <ChevronRight size={13} />
      </IslandButton>
    );
  } else if (activity.kind === 'empty') {
    actions = (
      <IslandButton tone="quiet" icon={<Plus size={13} strokeWidth={2.75} />} onClick={onAddTask}>
        添加任务
      </IslandButton>
    );
  }

  return (
    <div className="flex h-full gap-3">
      <IslandHero
        activity={activity}
        taskTime={task?.time ?? null}
        countdown={countdown}
        focusProgress={focusProgress}
        progress={progress}
        notificationBody={notification?.body}
        actions={actions}
        className="flex-[1.25]"
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-6 shrink-0 items-center justify-between">
          <span className="text-[12px] font-semibold tracking-wide text-white/50">接下来</span>
          <button
            type="button"
            data-testid="island-more"
            onClick={onOpenPanel}
            className="-mr-1.5 flex items-center gap-0.5 rounded-full py-0.5 pl-2 pr-1.5 text-[12px] font-semibold text-white/60 transition-colors hover:bg-white/10 hover:text-white"
          >
            更多 <ChevronRight size={13} />
          </button>
        </div>

        <div data-testid="island-upcoming" className="min-h-0 flex-1 overflow-hidden py-0.5">
          {upcoming.length === 0 ? (
            <p className="py-1.5 text-[13px] text-white/50">{emptyHint}</p>
          ) : (
            upcoming.slice(0, 3).map((item) => (
              <div key={item.id} className="flex h-6 items-center gap-2.5 text-[13px]">
                <span className="w-10 shrink-0 tabular-nums text-white/50">{item.time}</span>
                <span className="min-w-0 truncate text-white/85">{item.title}</span>
                {item.priority === 'high' && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: HIGH_PRIORITY }}
                    title="重要"
                  />
                )}
              </div>
            ))
          )}
        </div>

        {habits.length > 0 && (
          <div className="flex h-7 shrink-0 items-center gap-1.5 overflow-hidden">
            {habits.slice(0, 3).map((habit) => (
              <button
                key={habit.id}
                type="button"
                disabled={habitBusy === habit.id}
                title={`打卡「${habit.name}」`}
                onClick={() => onToggleHabit(habit)}
                className="flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.07] pl-2 pr-3 text-[12px] font-medium text-white/75 transition-colors hover:bg-white/[0.13] hover:text-white disabled:opacity-60"
              >
                <span className="h-3.5 w-3.5 rounded-full border-[1.5px] border-white/40" />
                {habit.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
