'use client';
import type { ReactNode } from 'react';
import { AlarmClock, Bell, Check, Plus } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { Button } from '@/components/motion/button/base';
import { cn } from '@/lib/utils';
import type { WeatherCurrent, WeatherDay } from '../../types';
import { formatTemperature, type IslandActivity, type TaskProgress } from '../islandUtils';
import { WeatherGlyph } from '../weatherIcon';
import { ISLAND_TONE } from './islandTheme';

/** 降水概率达到这个值时，在天气位里用颜色提示「要带伞」 */
const UMBRELLA_THRESHOLD = 40;
const RAIN_HINT = '#5AC8FA';

interface RingProps {
  size: number;
  stroke: number;
  /** 已完成的比例，0–1 */
  progress: number;
  color: string;
  children?: ReactNode;
}

/** 圆环进度：一圈底环，加一段按比例绘制的彩色弧 */
function Ring({ size, stroke, progress, color, children }: RingProps) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const ratio = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.2)"
          strokeWidth={stroke}
        />
        {/* 进度为 0 时不画弧：零长度的圆头弧会留下一个小圆点 */}
        {ratio > 0.001 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${circumference * ratio} ${circumference}`}
            style={{ transition: 'stroke-dasharray 600ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
        )}
      </svg>
      <span className="absolute inset-0 grid place-items-center">{children}</span>
    </span>
  );
}

interface IslandGlyphProps {
  activity: IslandActivity;
  size?: number;
  /** 专注剩余时间的比例 */
  focusProgress?: number;
  /** 今日任务的完成比例 */
  progress?: number;
}

/**
 * 事项的图形，是岛上唯一带颜色的地方：
 * 专注是圆环倒计时，到点与提醒是黄色圆底图标，全部完成是绿色对勾，其余保持黑白。
 */
export function IslandGlyph({ activity, size = 20, focusProgress = 0, progress = 0 }: IslandGlyphProps) {
  if (activity.kind === 'focus') {
    const dot = Math.round(size * 0.3);
    return (
      <Ring size={size} stroke={Math.max(2, Math.round(size / 12))} progress={focusProgress} color={ISLAND_TONE.focus}>
        <span className="rounded-full" style={{ width: dot, height: dot, background: ISLAND_TONE.focus }} />
      </Ring>
    );
  }
  if (activity.kind === 'pending') {
    return <Ring size={size} stroke={2} progress={progress} color="rgba(255,255,255,0.8)" />;
  }
  if (activity.kind === 'next') {
    const ring = size - 6;
    return (
      <span
        className={cn(
          'mx-[3px] shrink-0 rounded-full border-white/55',
          size >= 32 ? 'border-2' : 'border-[1.5px]',
        )}
        style={{ width: ring, height: ring }}
      />
    );
  }

  const isEmpty = activity.kind === 'empty';
  const fill =
    activity.kind === 'done'
      ? ISLAND_TONE.done
      : isEmpty
        ? 'rgba(255,255,255,0.16)'
        : ISLAND_TONE.alert;
  const icon = Math.round(size * 0.55);
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      {activity.kind === 'due' && <DueHalo />}
      <span
        className="relative grid place-items-center rounded-full"
        style={{ width: size, height: size, background: fill, color: isEmpty ? 'rgba(255,255,255,0.85)' : '#0b0b0f' }}
      >
        {activity.kind === 'done' ? (
          <Check size={icon} strokeWidth={3} />
        ) : isEmpty ? (
          <Plus size={icon} strokeWidth={2.5} />
        ) : activity.kind === 'notification' ? (
          <Bell size={icon} strokeWidth={2.5} />
        ) : (
          <AlarmClock size={icon} strokeWidth={2.5} />
        )}
      </span>
    </span>
  );
}

/** 到点时在图标外一圈缓缓扩散又消失的光晕 */
function DueHalo() {
  const reduce = useReducedMotion();
  if (reduce) return null;
  return (
    <motion.span
      aria-hidden="true"
      className="absolute rounded-full"
      style={{ inset: 0, background: `${ISLAND_TONE.alert}59` }}
      animate={{ scale: [1, 1.5], opacity: [0.7, 0] }}
      transition={{ duration: 1.6, repeat: Infinity, ease: 'easeOut' }}
    />
  );
}

interface IslandChipProps {
  activity: IslandActivity;
  focusProgress?: number;
  progress?: number;
  /** 紧凑模式（待机胶囊）：进度类事项不再重复显示副文案，圆环与对勾已经表达了进度 */
  compact?: boolean;
}

/** 待机胶囊中间的那一位：图形 + 事项 + 倒计时，放在一枚内嵌的圆角容器里 */
export function IslandChip({ activity, focusProgress = 0, progress = 0, compact = false }: IslandChipProps) {
  const tone = activity.tone;
  // 进度类事项的副文案（「0/3 已完成」）与主文案（「还有 3 项待完成」）意思重复，紧凑模式下省去
  const meta = compact && (activity.kind === 'pending' || activity.kind === 'done') ? null : activity.meta;
  return (
    <span
      data-testid="island-activity"
      title={`${activity.title} · ${activity.meta}`}
      className="flex h-8 min-w-0 shrink items-center gap-2 rounded-2xl bg-white/[0.07] pl-1.5 pr-3"
    >
      <IslandGlyph activity={activity} size={20} focusProgress={focusProgress} progress={progress} />
      <span className="min-w-0 truncate text-[13px] font-medium text-white/95">{activity.title}</span>
      {meta !== null && (
        <span
          className="shrink-0 text-[12px] font-medium tabular-nums"
          style={{ color: tone ? ISLAND_TONE[tone] : 'rgba(255,255,255,0.55)' }}
        >
          {meta}
        </span>
      )}
    </span>
  );
}

interface IslandWeatherProps {
  current: WeatherCurrent;
  today?: WeatherDay;
  /** 展开后追加今日温度区间与降水概率 */
  detail?: boolean;
}

/** 天气位：彩色天气图形 + 当前气温 + 天气现象 */
export function IslandWeather({ current, today, detail = false }: IslandWeatherProps) {
  const range = today
    ? `${formatTemperature(today.temperatureMin)} ~ ${formatTemperature(today.temperatureMax)}`
    : '';
  const umbrella = today && today.precipitationProbability >= UMBRELLA_THRESHOLD;
  return (
    <span
      className="flex shrink-0 items-center gap-1.5 whitespace-nowrap"
      title={`${current.condition}${range ? ` · ${range}` : ''}${
        today ? ` · 降水 ${today.precipitationProbability}%` : ''
      }`}
    >
      <WeatherGlyph kind={current.kind} isDay={current.isDay} size={detail ? 20 : 18} />
      <span className="text-[15px] font-semibold leading-none tabular-nums">
        {formatTemperature(current.temperature)}
      </span>
      <span className="text-[13px] font-medium text-white/65">{current.condition}</span>
      {detail && today && (
        <span className="text-[12px] font-medium tabular-nums text-white/45">
          {formatTemperature(today.temperatureMin)}~{formatTemperature(today.temperatureMax)}
          <span className="ml-1.5" style={umbrella ? { color: RAIN_HINT } : undefined}>
            降水 {today.precipitationProbability}%
          </span>
        </span>
      )}
    </span>
  );
}

/** 细进度条：已完成的部分用绿色 */
export function IslandProgress({ progress, className }: { progress: TaskProgress; className?: string }) {
  return (
    <span className={cn('flex shrink-0 items-center gap-2', className)}>
      <span className="h-1 w-16 overflow-hidden rounded-full bg-white/15">
        <span
          className="block h-full rounded-full transition-[width] duration-500"
          style={{ width: `${progress.percent}%`, background: ISLAND_TONE.done }}
        />
      </span>
      <span className="text-[12px] font-medium tabular-nums text-white/55">
        {progress.done}/{progress.total}
      </span>
    </span>
  );
}

type IslandButtonTone = 'fill' | 'focus' | 'quiet';

const BUTTON_TONE: Record<IslandButtonTone, string> = {
  fill: 'bg-white text-[#0b0b0f] hover:bg-[#e4e4e7]',
  focus: 'bg-[#5A6AF2] text-white hover:bg-[#4b5be6]',
  quiet: 'bg-white/10 text-white/85 hover:bg-white/[0.16]',
};

interface IslandButtonProps {
  tone?: IslandButtonTone;
  icon?: ReactNode;
  className?: string;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  'aria-label'?: string;
}

/** 岛上的胶囊按钮：在 beUI Button 之上换成岛自己的配色，保留它的按压回弹 */
export function IslandButton({
  tone = 'fill',
  icon,
  className,
  children,
  onClick,
  disabled,
  'aria-label': ariaLabel,
}: IslandButtonProps) {
  return (
    <Button
      type="button"
      size="sm"
      disabled={disabled}
      aria-label={ariaLabel}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={cn('h-8 shrink-0 gap-1.5 px-3.5 text-[13px] font-semibold', BUTTON_TONE[tone], className)}
    >
      {icon}
      {children}
    </Button>
  );
}
