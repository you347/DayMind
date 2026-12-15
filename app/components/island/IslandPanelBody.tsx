'use client';
import { useEffect, useRef } from 'react';
import {
  Check,
  ChevronUp,
  Clock3,
  Droplets,
  MoveHorizontal,
  Plus,
  Sparkles,
  Square,
  Thermometer,
  Umbrella,
  Wind,
} from 'lucide-react';
import { TaskCheck } from '@/components/motion/task-check';
import { Input } from '@/components/motion/input';
import { cn } from '@/lib/utils';
import type {
  HabitData,
  NotificationData,
  TaskData,
  WeatherCurrent,
  WeatherDay,
} from '../../types';
import NotificationCenter from '../NotificationCenter';
import {
  formatTemperature,
  isHabitChecked,
  type IslandActivity,
  type TaskProgress,
  type WeekBar,
} from '../islandUtils';
import { WeatherGlyph } from '../weatherIcon';
import { IslandClock } from './IslandClock';
import { IslandHero } from './IslandHero';
import { IslandButton } from './IslandParts';
import { weatherWash } from './islandTheme';

/** 面板里可一键开始的专注时长（分钟），都作用于下一项任务 */
const FOCUS_PRESETS = [15, 25, 45] as const;
const HIGH_PRIORITY = '#FF453A';
const RAIN_HINT = '#5AC8FA';
const UMBRELLA_THRESHOLD = 40;

const COLUMN = 'flex min-h-0 min-w-0 flex-col rounded-2xl p-3.5';
const COLUMN_TITLE = 'text-[12px] font-semibold tracking-wide text-white/50';
/** 今日温度区间条：从冷到暖的渐变，白点标出当前气温的位置 */
const TEMP_RANGE_GRADIENT = 'linear-gradient(90deg, #0A84FF 0%, #5AC8FA 28%, #30D158 55%, #FFD60A 80%, #FF9F0A 100%)';

/** 当前气温在今日最低与最高之间的位置（0–1）；区间无效时返回 null */
function temperatureRatio(current: number | null, day: WeatherDay | null): number | null {
  if (current === null || !day) return null;
  const span = day.temperatureMax - day.temperatureMin;
  if (!(span > 0)) return null;
  return Math.min(0.96, Math.max(0.04, (current - day.temperatureMin) / span));
}

export interface IslandPanelActions {
  onComplete: (task: TaskData) => void;
  onAddTask: () => void;
  onToggleHabit: (habit: HabitData) => void;
  onStartFocus: (minutes: number) => void;
  onStopFocus: () => void;
  onDismissNotification: () => void;
  onAskAi: () => void;
  onOpenToday: () => void;
  onCollapse: () => void;
  onToggleCenter: () => void;
  onCloseCenter: () => void;
  onDraftChange: (value: string) => void;
}

export interface IslandPanelBodyProps {
  now: Date | null;
  today: string;
  todayTasks: TaskData[];
  tomorrowTasks: TaskData[];
  nextTask: TaskData | null;
  progress: TaskProgress;
  weekKeys: string[];
  weekBars: WeekBar[];
  habits: HabitData[];
  habitBusy: string | null;
  activity: IslandActivity;
  /** 事项卡里「下一项」的完整倒计时 */
  countdown: string | null;
  /** 事项对应的任务 */
  task: TaskData | null;
  focusProgress: number;
  notification: NotificationData | null;
  dismissing: boolean;
  weather: {
    city: string;
    current: WeatherCurrent | null;
    today: WeatherDay | null;
    tomorrow: WeatherDay | null;
    advice: string;
  } | null;
  draft: string;
  adding: boolean;
  /** 快速添加任务的默认时间 */
  slotTime: string;
  error: string | null;
  /** 通知列表是否展开在面板里 */
  centerOpen: boolean;
  /** 面板打开后把光标放进快速添加框 */
  focusQuickAdd: boolean;
  actions: IslandPanelActions;
}

/**
 * 点击「更多」后展开的面板，三块内嵌的圆角容器：
 * 今日任务、习惯与专注、此刻的天气与明日预告。
 * 通知列表也在这块面板里展开，而不是另开一层浮层——悬浮窗只有岛这么大，浮层会被裁掉。
 */
export function IslandPanelBody({
  now,
  today,
  todayTasks,
  tomorrowTasks,
  nextTask,
  progress,
  weekKeys,
  weekBars,
  habits,
  habitBusy,
  activity,
  countdown,
  task,
  focusProgress,
  notification,
  dismissing,
  weather,
  draft,
  adding,
  slotTime,
  error,
  centerOpen,
  focusQuickAdd,
  actions,
}: IslandPanelBodyProps) {
  const quickAddRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusQuickAdd) quickAddRef.current?.focus();
  }, [focusQuickAdd]);

  const doneHabits = habits.filter((habit) => isHabitChecked(habit, today)).length;
  const weekDone = weekBars.reduce((sum, bar) => sum + bar.done, 0);
  const weekTotal = weekBars.reduce((sum, bar) => sum + bar.total, 0);
  const focused = activity.kind === 'focus';
  const showHero = activity.tone !== null;
  /** 事项卡占掉一行后，天气卡要排得紧凑一些，否则底部的「明日」会被挤出卡片 */
  const compact = showHero;
  const current = weather?.current ?? null;
  const todayWeather = weather?.today ?? null;
  const tomorrowWeather = weather?.tomorrow ?? null;
  const umbrella = (todayWeather?.precipitationProbability ?? 0) >= UMBRELLA_THRESHOLD;
  const shownCondition = current?.condition ?? todayWeather?.condition ?? '今日天气';
  const shownKind = current?.kind ?? todayWeather?.kind ?? 'cloud';
  const rangeRatio = temperatureRatio(current?.temperature ?? null, todayWeather);

  return (
    <div className="flex h-full flex-col gap-2">
      {centerOpen ? (
        <NotificationCenter embedded onClose={actions.onCloseCenter} />
      ) : (
        <>
          {showHero && (
            <div className="h-16 shrink-0">
              <IslandHero
                activity={activity}
                taskTime={task?.time ?? null}
                countdown={countdown}
                focusProgress={focusProgress}
                notificationBody={notification?.body}
                actions={
                  focused ? (
                    <IslandButton
                      tone="quiet"
                      icon={<Square size={10} fill="currentColor" />}
                      onClick={actions.onStopFocus}
                    >
                      结束专注
                    </IslandButton>
                  ) : notification ? (
                    <IslandButton onClick={actions.onDismissNotification} disabled={dismissing}>
                      知道了
                    </IslandButton>
                  ) : task ? (
                    <IslandButton
                      aria-label={`完成 ${task.title}`}
                      icon={<Check size={14} strokeWidth={2.75} />}
                      onClick={() => actions.onComplete(task)}
                    >
                      完成
                    </IslandButton>
                  ) : null
                }
              />
            </div>
          )}

          <div className="grid min-h-0 flex-1 grid-cols-[1.15fr_0.85fr_1fr] gap-3">
            {/* 今日任务 */}
            <section className={cn(COLUMN, 'bg-white/[0.06]')}>
              <header className="flex h-6 shrink-0 items-center justify-between">
                <h3 className={COLUMN_TITLE}>今日任务</h3>
                <span className="text-[12px] font-medium tabular-nums text-white/45">
                  {progress.done}/{progress.total}
                </span>
              </header>
              <div className="scrollbar-hide -mx-1.5 min-h-0 flex-1 overflow-y-auto px-1.5 py-0.5">
                {todayTasks.length === 0 && (
                  <p className="py-5 text-center text-[13px] text-white/45">今天还没有安排，在下方快速添加一条</p>
                )}
                {todayTasks.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2.5 rounded-xl px-1.5 py-[3px] transition-colors hover:bg-white/[0.05]"
                  >
                    <TaskCheck
                      checked={item.completed}
                      onCheckedChange={() => actions.onComplete(item)}
                      className="min-w-0 flex-1 gap-2.5 text-[13px]"
                    >
                      {item.title}
                    </TaskCheck>
                    <span className="shrink-0 text-[12px] tabular-nums text-white/45">{item.time}</span>
                    {item.priority === 'high' && !item.completed && (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ background: HIGH_PRIORITY }}
                        title="重要"
                      />
                    )}
                  </div>
                ))}
              </div>
              <div className="mt-2 flex h-10 shrink-0 items-center gap-2 rounded-xl bg-white/[0.07] pl-1 pr-2.5">
                <Input
                  ref={quickAddRef}
                  value={draft}
                  onChange={actions.onDraftChange}
                  onKeyDown={(event) => {
                    // Esc 交给岛去逐级收起；其余按键不冒泡，避免空格触发岛的「按回车展开」
                    if (event.key === 'Escape') return;
                    event.stopPropagation();
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      actions.onAddTask();
                    }
                  }}
                  onClick={(event) => event.stopPropagation()}
                  placeholder="快速添加任务，回车保存"
                  aria-label="快速添加任务"
                  maxLength={80}
                  disabled={adding}
                  leftIcon={<Plus size={14} />}
                  classNames={{
                    root: 'min-w-0 flex-1 gap-0',
                    field: 'h-8 rounded-[10px] border-transparent bg-transparent',
                    input: 'text-[13px] placeholder:text-white/40',
                    leftIcon: 'text-white/45',
                  }}
                />
                <span className="shrink-0 text-[12px] tabular-nums text-white/40">{slotTime}</span>
              </div>
            </section>

            {/* 习惯与专注 */}
            <section className={cn(COLUMN, 'bg-white/[0.06]')}>
              <header className="flex h-6 shrink-0 items-center justify-between">
                <h3 className={COLUMN_TITLE}>习惯打卡</h3>
                <span className="text-[12px] font-medium tabular-nums text-white/45">
                  {doneHabits}/{habits.length}
                </span>
              </header>
              <div className="scrollbar-hide -mx-1.5 min-h-0 flex-1 overflow-y-auto px-1.5 py-0.5">
                {habits.length === 0 && <p className="py-3 text-[13px] text-white/45">还没有设置习惯</p>}
                {habits.map((habit) => {
                  const checked = isHabitChecked(habit, today);
                  return (
                    <button
                      key={habit.id}
                      type="button"
                      disabled={habitBusy === habit.id}
                      aria-pressed={checked}
                      onClick={() => actions.onToggleHabit(habit)}
                      className="flex h-8 w-full items-center gap-2.5 rounded-xl px-1.5 text-left transition-colors hover:bg-white/[0.05] disabled:opacity-60"
                    >
                      <span
                        className={cn(
                          'grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border-[1.5px] transition-colors',
                          checked
                            ? 'border-transparent bg-[#30D158] text-[#062b16]'
                            : 'border-white/35 text-transparent',
                        )}
                      >
                        <Check size={11} strokeWidth={3} />
                      </span>
                      <span className={cn('min-w-0 truncate text-[13px]', checked ? 'text-white/45' : 'text-white/85')}>
                        {habit.name}
                      </span>
                      <span className="ml-auto flex shrink-0 gap-[3px]">
                        {weekKeys.map((key) => (
                          <span
                            key={key}
                            className={cn('h-1.5 w-1.5 rounded-full', habit.checks.includes(key) ? 'bg-[#30D158]' : 'bg-white/15')}
                          />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* 还没有设置习惯时，近 7 天的柱状图必然是空的，整块收起，把空间留给下面的专注 */}
              {habits.length > 0 && (
                <div className="mt-2 shrink-0">
                  <div className="flex items-center justify-between text-[12px] text-white/45">
                    <span>近 7 天</span>
                    <span className="tabular-nums">
                      {weekDone}/{weekTotal} 完成
                    </span>
                  </div>
                  <div className="mt-1.5 flex h-10 items-end gap-1.5">
                    {weekBars.map((bar) => (
                      <div key={bar.key} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${bar.key} ${bar.done}/${bar.total}`}>
                        <div className="flex h-6 w-full items-end overflow-hidden rounded-[6px] bg-white/10">
                          <div
                            className="w-full rounded-[6px] bg-[#30D158] transition-[height] duration-500"
                            style={{ height: `${bar.percent}%` }}
                          />
                        </div>
                        <span className="text-[11px] leading-none text-white/40">{bar.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-2 flex h-12 shrink-0 flex-col justify-center rounded-xl bg-white/[0.07] px-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[13px] font-medium text-white/60">
                    <Clock3 size={13} /> 专注
                  </span>
                  {focused ? (
                    <button
                      type="button"
                      onClick={actions.onStopFocus}
                      className="flex items-center gap-1.5 rounded-full bg-white px-2.5 py-[3px] text-[12px] font-semibold tabular-nums text-[#0b0b0f] transition-colors hover:bg-[#e4e4e7]"
                    >
                      <Square size={9} fill="currentColor" />
                      {activity.meta} · 结束
                    </button>
                  ) : nextTask ? (
                    <div className="flex items-center gap-1">
                      {FOCUS_PRESETS.map((minutes) => (
                        <button
                          key={minutes}
                          type="button"
                          aria-label={`专注「${nextTask.title}」${minutes} 分钟`}
                          title={`专注「${nextTask.title}」${minutes} 分钟`}
                          onClick={() => actions.onStartFocus(minutes)}
                          className="rounded-full bg-white px-2 py-[3px] text-[12px] font-semibold tabular-nums text-[#0b0b0f] transition-colors hover:bg-[#e4e4e7]"
                        >
                          {minutes}
                        </button>
                      ))}
                      <span className="text-[12px] text-white/45">分钟</span>
                    </div>
                  ) : (
                    <span className="text-[12px] text-white/45">没有待开始的任务</span>
                  )}
                </div>
                {/* 没有下一项时有三种情况：今天没有任务、全部做完、剩下的都过了时间还没做完 */}
                <p className="mt-0.5 truncate text-[12px] text-white/45">
                  {focused
                    ? `「${activity.title}」· 剩余 ${activity.meta}`
                    : nextTask
                      ? `下一项 ${nextTask.time} ${nextTask.title}`
                      : progress.total === 0
                        ? '今天还没有安排'
                        : progress.done === progress.total
                          ? '今天的任务都已完成'
                          : `还有 ${progress.total - progress.done} 项过了时间还没完成`}
                </p>
              </div>
            </section>

            {/* 此刻：时钟、天气与明日 */}
            <section
              className={cn(COLUMN, 'overflow-hidden')}
              style={{
                background: weather ? weatherWash(shownKind, current?.isDay ?? true) : 'rgba(255,255,255,0.06)',
              }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <IslandClock now={now} withSeconds className="text-[30px] font-semibold leading-none tracking-tight" />
                  <p className="mt-1.5 truncate text-[12px] font-medium text-white/60">
                    {weather?.city ? `天气 · ${weather.city}` : '天气'}
                  </p>
                </div>
                {weather && <WeatherGlyph kind={shownKind} isDay={current?.isDay ?? true} size={36} />}
              </div>

              {weather ? (
                <>
                  <div className="mt-3 flex items-baseline gap-2">
                    {current && (
                      <span className="text-[34px] font-light leading-none tabular-nums">
                        {formatTemperature(current.temperature)}
                      </span>
                    )}
                    <span className="truncate text-[14px] font-semibold text-white/90">{shownCondition}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] font-medium tabular-nums text-white/65">
                    {todayWeather && <span>最高 {formatTemperature(todayWeather.temperatureMax)}</span>}
                    {todayWeather && <span>最低 {formatTemperature(todayWeather.temperatureMin)}</span>}
                    {todayWeather && (
                      <span style={umbrella ? { color: RAIN_HINT } : undefined}>
                        降水 {todayWeather.precipitationProbability}%
                      </span>
                    )}
                  </div>
                  {current && (
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] tabular-nums text-white/50">
                      <span className="flex items-center gap-1">
                        <Thermometer size={12} /> 体感 {formatTemperature(current.feelsLike)}
                      </span>
                      {current.humidity !== null && (
                        <span className="flex items-center gap-1">
                          <Droplets size={12} /> {current.humidity}%
                        </span>
                      )}
                      {current.windSpeed !== null && (
                        <span className="flex items-center gap-1">
                          <Wind size={12} /> {current.windSpeed} km/h
                        </span>
                      )}
                    </div>
                  )}
                  {!compact && rangeRatio !== null && (
                    <div
                      className="relative mt-2.5 h-1 rounded-full"
                      style={{ background: TEMP_RANGE_GRADIENT }}
                      title={`当前气温在今日 ${formatTemperature(todayWeather?.temperatureMin ?? 0)} ~ ${formatTemperature(todayWeather?.temperatureMax ?? 0)} 之间`}
                    >
                      <span
                        className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white"
                        style={{ left: `${rangeRatio * 100}%`, boxShadow: '0 0 0 2px rgba(0,0,0,0.22)' }}
                      />
                    </div>
                  )}
                  <p className={cn('mt-2 flex items-start gap-1.5 text-[12px] leading-5 text-white/75', compact && 'mt-1.5')}>
                    <Umbrella size={13} className="mt-px shrink-0 text-white/55" />
                    {/* 文字最多一到两行：line-clamp 要套在文字上，放在 flex 容器上不生效 */}
                    <span className={compact ? 'line-clamp-1' : 'line-clamp-2'}>{weather.advice}</span>
                  </p>
                </>
              ) : (
                <p className="mt-3 text-[13px] text-white/45">天气暂不可用</p>
              )}

              <div className="mt-auto pt-2.5">
                <div className="h-0.5 w-full rounded-full bg-white/10" />
                <p className="mt-2 text-[12px] font-medium text-white/45">明日</p>
                <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-white/80">
                  {tomorrowWeather && <WeatherGlyph kind={tomorrowWeather.kind} size={15} />}
                  <span className="shrink-0 tabular-nums">
                    {tomorrowWeather
                      ? `${tomorrowWeather.condition} ${formatTemperature(tomorrowWeather.temperatureMin)}~${formatTemperature(tomorrowWeather.temperatureMax)}`
                      : '天气未知'}
                  </span>
                  <span className="min-w-0 truncate text-white/55">
                    {tomorrowTasks.length > 0
                      ? `${tomorrowTasks.length} 项任务 · 最早 ${tomorrowTasks[0].time}`
                      : '暂无安排'}
                  </span>
                </p>
              </div>
            </section>
          </div>
        </>
      )}

      <div className="flex h-10 shrink-0 items-center justify-between">
        <span className="flex items-center gap-1.5 text-[12px] text-white/40">
          <MoveHorizontal size={13} /> 拖动可移动 · Esc 收起
        </span>
        <div className="flex min-w-0 items-center gap-2">
          {error && (
            <span role="alert" className="max-w-[240px] truncate text-[12px] font-medium text-[#FF6B6B]">
              {error}
            </span>
          )}
          {!centerOpen && (
            <IslandButton tone="quiet" icon={<Sparkles size={13} />} onClick={actions.onAskAi}>
              问 AI
            </IslandButton>
          )}
          {!centerOpen && <IslandButton onClick={actions.onOpenToday}>打开今日计划</IslandButton>}
          <button
            type="button"
            aria-label="收起"
            title="收起"
            onClick={actions.onCollapse}
            className="grid size-8 shrink-0 place-items-center rounded-full bg-white/10 text-white/70 transition-colors hover:bg-white/[0.16] hover:text-white"
          >
            <ChevronUp size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
