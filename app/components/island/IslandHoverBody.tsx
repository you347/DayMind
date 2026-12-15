'use client';
import { Umbrella } from 'lucide-react';
import { formatDateLabel, greetingForHour, type TaskProgress } from '../islandUtils';
import { IslandProgress } from './IslandParts';

interface IslandHoverBodyProps {
  now: Date | null;
  progress: TaskProgress;
  /** 天气接口给出的出行建议 */
  advice: string | null;
}

/** 悬停时在顶栏下多出的一行：日期与问候、出行建议、今日进度 */
export function IslandHoverBody({ now, progress, advice }: IslandHoverBodyProps) {
  return (
    <div className="flex h-full items-center gap-4">
      <span className="shrink-0 whitespace-nowrap text-[13px] font-medium text-white/60">
        {now ? `${formatDateLabel(now)} · ${greetingForHour(now.getHours())}` : ''}
      </span>
      {advice && (
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[12px] text-white/50">
          <Umbrella size={13} className="shrink-0" />
          <span className="truncate">{advice}</span>
        </span>
      )}
      {progress.total > 0 && <IslandProgress progress={progress} className="ml-auto" />}
    </div>
  );
}
