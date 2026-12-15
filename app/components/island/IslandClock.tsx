'use client';
import { useEffect, useState } from 'react';
import { DigitSwap } from '@/components/motion/digit-swap';
import { cn } from '@/lib/utils';
import { formatClock } from '../islandUtils';

interface IslandClockProps {
  /** 时与分来自父组件的分钟级时钟 */
  now: Date | null;
  /** 在右侧追加较小的秒数；秒数由本组件自己每秒刷新，不牵动整座岛 */
  withSeconds?: boolean;
  className?: string;
}

/**
 * 灵动岛时钟：数字变化时用 beUI DigitSwap 向上滚动。
 *
 * 对读屏隐藏：岛的外层容器是 live region，每分钟播报一次时间只会形成干扰，
 * 需要时间的用户系统本身就会提供。now 为 null（客户端首帧之前）时渲染等宽占位，
 * 避免时钟出现时其余内容横向跳动。
 */
export function IslandClock({ now, withSeconds = false, className }: IslandClockProps) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!withSeconds) return;
    const tick = () => setSeconds(new Date().getSeconds());
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [withSeconds]);

  if (!now) {
    return (
      <span aria-hidden="true" className={cn('invisible tabular-nums', className)}>
        {withSeconds ? '00:00:00' : '00:00'}
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      data-testid="island-clock"
      className={cn('inline-flex items-baseline whitespace-nowrap tabular-nums', className)}
    >
      <DigitSwap value={formatClock(now)} />
      {withSeconds && (
        <DigitSwap
          value={`:${String(seconds).padStart(2, '0')}`}
          className="text-[0.5em] font-semibold text-white/55"
        />
      )}
    </span>
  );
}
