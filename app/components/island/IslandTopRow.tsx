'use client';
import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { WeatherCurrent, WeatherDay } from '../../types';
import {
  formatDateLabel,
  greetingForHour,
  type IslandActivity,
  type IslandState,
  type TaskProgress,
} from '../islandUtils';
import { IslandChip, IslandWeather } from './IslandParts';
import { IslandClock } from './IslandClock';

interface IslandTopRowProps {
  state: IslandState;
  now: Date | null;
  activity: IslandActivity;
  /** 专注剩余时间的比例 */
  focusProgress: number;
  progress: TaskProgress;
  weather: { current: WeatherCurrent; today?: WeatherDay } | null;
  /** 面板里追加在右端的铃铛与锁定 */
  trailing?: ReactNode;
}

/**
 * 四种状态共用的顶栏：时钟在左、天气在右，中间在待机与悬停时是正在进行的事项，
 * 展开后换成日期与问候。它在状态切换时不会重新挂载，
 * 所以时钟和天气始终留在原处，岛长大时只是被拉开，而不是消失再出现。
 */
export function IslandTopRow({
  state,
  now,
  activity,
  focusProgress,
  progress,
  weather,
  trailing,
}: IslandTopRowProps) {
  const reduce = useReducedMotion();
  const compact = state === 'idle' || state === 'hover';
  const swap = {
    initial: reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.9 },
    animate: reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 },
    exit: { opacity: 0, transition: { duration: 0.1 } },
  } as const;

  return (
    <div className="relative flex h-10 shrink-0 items-center gap-3 px-4">
      <IslandClock now={now} className="shrink-0 text-[17px] font-semibold leading-none tracking-tight" />
      <AnimatePresence initial={false} mode="popLayout">
        {compact ? (
          <motion.span key="activity" className="flex min-w-0 items-center" {...swap}>
            <IslandChip
              activity={activity}
              focusProgress={focusProgress}
              progress={progress.total === 0 ? 0 : progress.done / progress.total}
              compact={state === 'idle'}
            />
          </motion.span>
        ) : (
          <motion.span key="date" className="min-w-0 truncate text-[13px] font-medium text-white/60" {...swap}>
            {now ? `${formatDateLabel(now)} · ${greetingForHour(now.getHours())}` : ''}
          </motion.span>
        )}
      </AnimatePresence>
      <span className="ml-auto flex shrink-0 items-center">
        {weather && <IslandWeather current={weather.current} today={weather.today} detail={state !== 'idle'} />}
      </span>
      {trailing}
    </div>
  );
}
