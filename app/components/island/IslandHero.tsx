'use client';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { IslandActivity } from '../islandUtils';
import { IslandGlyph, IslandProgress } from './IslandParts';
import { ISLAND_TONE, islandTintWash } from './islandTheme';

interface IslandHeroProps {
  activity: IslandActivity;
  /** 事项对应任务的时间，例如「14:30」 */
  taskTime?: string | null;
  /** 「下一项」的完整倒计时：卡片里空间更大，可以比胶囊里显示得更完整 */
  countdown?: string | null;
  /** 专注剩余时间的比例 */
  focusProgress?: number;
  progress?: { done: number; total: number; percent: number };
  /** 提醒的正文 */
  notificationBody?: string | null;
  /** 右侧的操作，按「主操作在上」自上而下排列 */
  actions?: ReactNode;
  className?: string;
}

/**
 * 事项卡：把顶栏里那一枚小小的事项放大成一块可以操作的卡片。
 * 有需要强调的事项时底色带上它的颜色，没有时只是一块中性灰。
 */
export function IslandHero({
  activity,
  taskTime,
  countdown = null,
  focusProgress = 0,
  progress,
  notificationBody,
  actions,
  className,
}: IslandHeroProps) {
  const label =
    activity.kind === 'notification'
      ? 'DayMind 提醒'
      : activity.kind === 'focus'
        ? '专注中'
        : activity.kind === 'due'
          ? `到点了${taskTime ? ` · ${taskTime}` : ''}`
          : activity.kind === 'next'
            ? `接下来${taskTime ? ` · ${taskTime}` : ''}`
            : activity.kind === 'pending'
              ? '今日进度'
              : '今日';
  const isNotice = activity.kind === 'notification';
  const showProgress = (activity.kind === 'pending' || activity.kind === 'done') && progress;

  return (
    <div
      data-testid="island-hero"
      className={cn('flex h-full min-w-0 items-center gap-3.5 rounded-2xl px-4', className)}
      style={{
        background: activity.tone ? islandTintWash(activity.tone) : 'rgba(255,255,255,0.06)',
      }}
    >
      <IslandGlyph
        activity={activity}
        size={40}
        focusProgress={focusProgress}
        progress={progress && progress.total > 0 ? progress.done / progress.total : 0}
      />
      <div className="min-w-0 flex-1">
        <div className="text-[12px] font-medium leading-4 text-white/60">{label}</div>
        <div
          className={cn(
            'mt-0.5 truncate font-semibold leading-tight text-white',
            isNotice ? 'text-[16px]' : 'text-[20px]',
          )}
          title={activity.title}
        >
          {activity.title}
        </div>
        {isNotice && notificationBody && (
          <p className="mt-0.5 truncate text-[13px] leading-5 text-white/60">{notificationBody}</p>
        )}
        {showProgress ? (
          <IslandProgress progress={showProgress} className="mt-1.5" />
        ) : (
          !isNotice && (
            <div
              className="mt-0.5 text-[13px] font-medium leading-5 tabular-nums"
              style={{ color: activity.tone ? ISLAND_TONE[activity.tone] : 'rgba(255,255,255,0.6)' }}
            >
              {activity.kind === 'next' && countdown ? countdown : activity.meta}
            </div>
          )
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-col gap-1.5">{actions}</div>}
    </div>
  );
}
