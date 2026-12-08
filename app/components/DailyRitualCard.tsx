'use client';
import { useMemo, useSyncExternalStore } from 'react';
import { ArrowRight, MoonStar, Sunrise } from 'lucide-react';

export type RitualKind = 'morning' | 'evening';

interface DailyRitualCardProps {
  /** 今日任务总数 */
  total: number;
  /** 今日已完成数 */
  completed: number;
  /** 点击一键按钮：发起晨间规划或晚间复盘 */
  onStart: (kind: RitualKind) => void;
  disabled?: boolean;
}

// 05:00–11:59 晨间；18:00–04:59 晚间；其余（12:00–17:59）延续晨间规划入口
function resolveKind(hour: number): RitualKind {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 18 || hour < 5) return 'evening';
  return 'morning';
}

const COPY: Record<
  RitualKind,
  {
    eyebrow: string;
    title: string;
    desc: string;
    action: string;
    Icon: typeof Sunrise;
    glow: string;
    accent: string;
  }
> = {
  morning: {
    eyebrow: '晨间规划',
    title: '为新的一天定好节奏',
    desc: '让 DayMind 结合你的目标，一键生成今天的行动清单。',
    action: '生成今日计划',
    Icon: Sunrise,
    glow: 'from-amber-300/45 via-orange-300/25 to-transparent',
    accent: 'text-amber-600',
  },
  evening: {
    eyebrow: '晚间复盘',
    title: '把今天收成一份礼物',
    desc: '回顾今天的完成情况，沉淀经验，为明天铺路。',
    action: '发起今日复盘',
    Icon: MoonStar,
    glow: 'from-indigo-400/45 via-violet-400/25 to-transparent',
    accent: 'text-indigo-500',
  },
};

// 本地小时只在客户端可得：服务端快照返回 null 保证 SSR 一致，hydration 后再取真实值
const subscribeHour = () => () => {};
const getClientHour = () => new Date().getHours();
const getServerHour = () => null;

/** 聊天页天气卡下方的每日仪式卡：按时段展示晨间规划 / 晚间复盘与今日完成进度 */
export default function DailyRitualCard({
  total,
  completed,
  onStart,
  disabled = false,
}: DailyRitualCardProps) {
  const hour = useSyncExternalStore<number | null>(subscribeHour, getClientHour, getServerHour);

  const kind = hour === null ? 'morning' : resolveKind(hour);
  const copy = COPY[kind];
  const percent = useMemo(
    () => (total > 0 ? Math.round((Math.min(completed, total) / total) * 100) : 0),
    [total, completed],
  );

  if (hour === null) return null;

  const { Icon } = copy;

  return (
    <div className="shrink-0 px-6 md:px-10 pt-3">
      <div className="relative overflow-hidden rounded-[26px] border border-[var(--line)] bg-[var(--surface)] backdrop-blur-xl p-5 shadow-sm animate-in fade-in slide-in-from-top-1 duration-300">
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -top-16 -right-10 h-44 w-44 rounded-full bg-gradient-to-br ${copy.glow} blur-2xl`}
        />

        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-start gap-3.5">
            <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--surface-soft)] border border-[var(--line)]">
              <Icon size={22} className={copy.accent} />
            </span>
            <div className="min-w-0">
              <p className={`text-[11px] font-bold tracking-[0.18em] ${copy.accent}`}>
                {copy.eyebrow}
              </p>
              <h3 className="mt-1 text-[17px] font-bold leading-snug text-[var(--ink-strong)]">
                {copy.title}
              </h3>
              <p className="mt-1 text-[12px] leading-relaxed text-[var(--ink-muted)]">{copy.desc}</p>
            </div>
          </div>

          <div className="flex items-center gap-4 sm:flex-col sm:items-end">
            <div className="text-right">
              <p className="text-[11px] font-medium text-[var(--ink-muted)]">今日进度</p>
              <p className="mt-0.5 text-[15px] font-bold text-[var(--ink-strong)]">
                {completed}
                <span className="text-[var(--ink-muted)] font-semibold"> / {total}</span>
              </p>
            </div>
            <div className="h-1.5 w-28 overflow-hidden rounded-full bg-[var(--surface-soft)]">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-500"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        </div>

        <div className="relative mt-4 flex items-center justify-between gap-3">
          <p className="text-[11px] text-[var(--ink-muted)]">
            {total === 0
              ? '今天还没有安排，先让 DayMind 帮你规划吧'
              : percent >= 100
                ? '今天的任务已全部完成，干得漂亮'
                : `已完成 ${percent}%，继续保持节奏`}
          </p>
          <button
            type="button"
            onClick={() => onStart(kind)}
            disabled={disabled}
            className="flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2.5 text-[13px] font-bold text-[var(--on-accent)] shadow-sm transition-[transform,opacity] duration-200 hover:opacity-90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {copy.action}
            <ArrowRight size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}