'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { Activity, CalendarDays, CheckCircle2, Clock, Flame, Target, Timer, TrendingUp } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { recentDateKeys, toDateKey, weekdayLabel } from '../../../lib/date';
import { fetchFocusSessions, fetchGoals, fetchHabits, fetchMoodLogs } from '../../../lib/api';
import { buildFocusHeatmap, buildHourlyFocus, calcHabitRate } from '../../../lib/insights';
import {
  DonutChart,
  DonutChartCenter,
  DonutChartLegend,
  DonutChartPlot,
} from '@/components/charts/donut-chart';
import { Sparkline } from '@/components/charts/sparkline';
import { NumberTicker } from '@/components/motion/number-ticker';
import { FocusSessionRecord, GoalData, HabitData, Mood, MoodLogRecord, TaskData } from '../../types';

type Range = 'week' | 'month';

/**
 * 热力等级 0-4 对应的底色，与 buildFocusHeatmap 的 level 一一对应。
 * 走 --heat-* token 而不是 Tailwind 色阶：.dark 会 remap blue-100 等档位，
 * 那样深色下 0→4 的亮度顺序会倒挂。
 */
const HEAT_CLASSES = [
  'bg-[var(--heat-0)]',
  'bg-[var(--heat-1)]',
  'bg-[var(--heat-2)]',
  'bg-[var(--heat-3)]',
  'bg-[var(--heat-4)]',
] as const;

const MOOD_LABEL: Record<Mood, string> = {
  happy: '愉悦',
  sad: '低落',
  anxious: '焦虑',
  tired: '疲惫',
  focused: '专注',
  peaceful: '平静',
};

function minutesOf(task: TaskData): number {
  if (typeof task.estimatedMinutes === 'number') return task.estimatedMinutes;
  const hours = task.duration?.match(/(\d+(?:\.\d+)?)\s*(小时|h)/i);
  if (hours) return Math.round(Number(hours[1]) * 60);
  const minutes = task.duration?.match(/(\d+)/);
  return minutes ? Number(minutes[1]) : 30;
}

function sumMinutes(tasks: TaskData[]): number {
  return tasks.reduce((sum, task) => sum + minutesOf(task), 0);
}

export default function InsightsView() {
  const [range, setRange] = useState<Range>('week');
  const tasks = useAppStore((state) => state.tasks);
  const energy = useAppStore((state) => state.energy);
  const mood = useAppStore((state) => state.mood);
  const [focusSessions, setFocusSessions] = useState<FocusSessionRecord[]>([]);
  const [moodLogs, setMoodLogs] = useState<MoodLogRecord[]>([]);
  const [goals, setGoals] = useState<GoalData[]>([]);
  const [habits, setHabits] = useState<HabitData[]>([]);
  /** 以页面加载时刻为统计窗口基准，避免渲染期间调用 Date.now */
  const [nowTs] = useState(() => Date.now());

  // 拉取最近 84 天真实专注记录（覆盖 12 周热力图，小时分布取其中近 28 天），失败时保持为空
  useEffect(() => {
    let alive = true;
    fetchFocusSessions(84)
      .then((rows) => {
        if (alive) setFocusSessions(rows);
      })
      .catch((error) => console.error('[insights] load focus sessions failed', error));
    return () => {
      alive = false;
    };
  }, []);

  // 拉取最近 28 天心情/能量历史（AI 对话产出 meta 时追加），失败时保持为空
  useEffect(() => {
    let alive = true;
    fetchMoodLogs(28)
      .then((rows) => {
        if (alive) setMoodLogs(rows);
      })
      .catch((error) => console.error('[insights] load mood logs failed', error));
    return () => {
      alive = false;
    };
  }, []);

  // 目标进度只为「进行中」的目标展示；无目标时整块不渲染
  useEffect(() => {
    let alive = true;
    fetchGoals()
      .then(({ goals: rows }) => {
        if (alive) setGoals(rows);
      })
      .catch((error) => console.error('[insights] load goals failed', error));
    return () => {
      alive = false;
    };
  }, []);

  const activeGoals = useMemo(() => goals.filter((goal) => goal.status === 'active'), [goals]);

  // 拉取习惯列表用于计算近 30 天完成率，失败时该区块不渲染
  useEffect(() => {
    let alive = true;
    fetchHabits()
      .then((rows) => {
        if (alive) setHabits(rows);
      })
      .catch((error) => console.error('[insights] load habits failed', error));
    return () => {
      alive = false;
    };
  }, []);

  const heatmap = useMemo(() => buildFocusHeatmap(focusSessions, 12, nowTs), [focusSessions, nowTs]);
  const hourly = useMemo(() => buildHourlyFocus(focusSessions, 28, nowTs), [focusSessions, nowTs]);
  const habitRates = useMemo(
    () => habits.map((habit) => ({ habit, rate: calcHabitRate(habit, 30, nowTs) })),
    [habits, nowTs],
  );
  const maxHourly = Math.max(...hourly, 1);
  const heatmapTotal = heatmap.reduce((sum, day) => sum + day.minutes, 0);

  const stats = useMemo(() => {
    const isWeek = range === 'week';
    const keys = recentDateKeys(isWeek ? 7 : 28);
    const keySet = new Set(keys);
    const scoped = tasks.filter((task) => keySet.has(task.date));
    const done = scoped.filter((task) => task.completed);

    const bars = isWeek
      ? keys.map((key) => ({
          label: weekdayLabel(key),
          hint: key,
          minutes: sumMinutes(done.filter((task) => task.date === key)),
        }))
      : Array.from({ length: 4 }, (_, index) => {
          const slice = keys.slice(index * 7, index * 7 + 7);
          const sliceSet = new Set(slice);
          return {
            label: `第 ${index + 1} 周`,
            hint: `${slice[0]} ~ ${slice[slice.length - 1]}`,
            minutes: sumMinutes(done.filter((task) => sliceSet.has(task.date))),
          };
        });

    const focusMinutes = sumMinutes(done);
    const rate = scoped.length > 0 ? Math.round((done.length / scoped.length) * 100) : 0;
    const maxMinutes = Math.max(...bars.map((bar) => bar.minutes), 1);

    // 未完成任务再分两类：日期已过的是「逾期」，其余是「待办」
    const today = recentDateKeys(1)[0];
    const pending = scoped.filter((task) => !task.completed);
    const overdue = pending.filter((task) => task.date < today).length;

    const todayDone = tasks.some((task) => task.date === recentDateKeys(1)[0] && task.completed);
    const descending = recentDateKeys(30).reverse();
    let streak = 0;
    for (let index = todayDone ? 0 : 1; index < descending.length; index += 1) {
      const key = descending[index];
      if (tasks.some((task) => task.date === key && task.completed)) streak += 1;
      else break;
    }

    // 真实专注：番茄钟落库的会话汇总（完成 + 中途停止都算实际投入）
    const rangeStartMs = nowTs - (isWeek ? 7 : 28) * 86_400_000;
    const realSessions = focusSessions.filter(
      (session) => new Date(session.startedAt).getTime() >= rangeStartMs,
    );
    const realFocusMs = realSessions.reduce((sum, session) => sum + session.durationMs, 0);

    // 近 7 天每天平均能量（AI 对话 meta 快照），无记录的天为 null（画底线）
    const energyTrend = recentDateKeys(7).map((key) => {
      const dayLogs = moodLogs.filter((log) => toDateKey(new Date(log.createdAt)) === key);
      if (dayLogs.length === 0) {
        return { label: weekdayLabel(key), hint: key, energy: null as number | null, count: 0 };
      }
      return {
        label: weekdayLabel(key),
        hint: key,
        energy: Math.round(dayLogs.reduce((sum, log) => sum + log.energy, 0) / dayLogs.length),
        count: dayLogs.length,
      };
    });

    return {
      scopedCount: scoped.length,
      doneCount: done.length,
      overdueCount: overdue,
      todoCount: pending.length - overdue,
      focusMinutes,
      rate,
      bars,
      maxMinutes,
      streak,
      realFocusMinutes: Math.round(realFocusMs / 60_000),
      realFocusCount: realSessions.length,
      energyTrend,
    };
  }, [tasks, range, focusSessions, nowTs, moodLogs]);

  /** 任务去向环形图的分段：颜色跟随主题；取值为 0 的分段由组件自动省略 */
  const outcomeSegments = [
    { id: 'done', name: '已完成', color: 'var(--success)', value: stats.doneCount },
    { id: 'overdue', name: '逾期未完成', color: 'var(--danger)', value: stats.overdueCount },
    { id: 'todo', name: '待办', color: 'var(--accent)', value: stats.todoCount },
  ];

  const circumference = 2 * Math.PI * 70;

  return (
    <div className="flex-1 p-4 md:p-8 space-y-4 md:space-y-8 max-md:overflow-x-clip animate-in fade-in slide-in-from-bottom-4 duration-700">
      <header className="flex justify-between items-end flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-[var(--ink-strong)]">数据洞察</h2>
          <p className="text-slate-500 text-sm mt-1">
            根据你的真实任务完成情况与当前状态自动生成
          </p>
        </div>
        <div className="flex bg-white/50 backdrop-blur-md p-1 rounded-xl border border-white max-md:w-full">
          <button
            type="button"
            onClick={() => setRange('week')}
            className={`px-4 py-1.5 text-xs font-bold rounded-lg transition-colors max-md:min-h-11 max-md:flex-1 ${
              range === 'week' ? 'bg-white shadow-sm text-blue-600' : 'text-slate-400'
            }`}
          >
            近 7 天
          </button>
          <button
            type="button"
            onClick={() => setRange('month')}
            className={`px-4 py-1.5 text-xs font-bold rounded-lg transition-colors max-md:min-h-11 max-md:flex-1 ${
              range === 'month' ? 'bg-white shadow-sm text-blue-600' : 'text-slate-400'
            }`}
          >
            近 4 周
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="md:col-span-2 bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-6 shadow-sm">
          <div className="flex justify-between items-center mb-8">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-blue-100 text-blue-600 rounded-xl">
                <TrendingUp size={18} />
              </div>
              <h3 className="font-bold text-slate-700">
                专注时长（{range === 'week' ? '近 7 天' : '近 4 周'}）
              </h3>
            </div>
            <span className="text-sm font-bold text-blue-600">
              共 {stats.focusMinutes} 分钟
            </span>
          </div>

          {stats.scopedCount === 0 ? (
            <div className="h-48 flex flex-col items-center justify-center text-center">
              <p className="text-sm font-bold text-slate-500">这段时间还没有任务</p>
              <p className="text-xs text-slate-400 mt-1">
                去「今日计划」和 DayMind 聊聊，或点右上角「新建任务」。
              </p>
            </div>
          ) : (
            <div className="flex items-end justify-between h-48 gap-2 px-2">
              {stats.bars.map((bar) => (
                <div
                  key={bar.hint}
                  className="flex-1 h-full flex flex-col items-center justify-end gap-2 group"
                >
                  <div
                    title={`${bar.hint} · ${bar.minutes > 0 ? `${bar.minutes} 分钟` : '无记录'}`}
                    className="w-full bg-gradient-to-t from-blue-500 to-blue-300 rounded-t-xl transition-all duration-500 group-hover:brightness-110 relative"
                    style={{
                      height: bar.minutes > 0
                        ? `${Math.max(8, Math.round((bar.minutes / stats.maxMinutes) * 150))}px`
                        : '4px',
                    }}
                  >
                    <div className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap bg-[var(--ink-strong)] text-[var(--app-bg)] text-[10px] py-1 px-2 rounded opacity-0 group-hover:opacity-100 transition-opacity z-10">
                      {bar.minutes > 0 ? `${bar.minutes} 分钟` : '无记录'}
                    </div>
                  </div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">
                    {bar.label}
                  </span>
                </div>
              ))}
            </div>
          )}
          <p className="text-[10px] text-slate-400 mt-4">仅统计已完成任务的预计时长</p>
        </div>

        <div className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-6 shadow-sm flex flex-col items-center justify-center text-center">
          <h3 className="font-bold text-slate-700 mb-6 self-start">当前能量（Energy）</h3>
          <div className="relative w-40 h-40 mb-6">
            <svg className="w-full h-full transform -rotate-90" viewBox="0 0 160 160">
              <circle
                cx="80"
                cy="80"
                r="70"
                stroke="currentColor"
                strokeWidth="12"
                fill="transparent"
                className="text-slate-100"
              />
              <circle
                cx="80"
                cy="80"
                r="70"
                stroke="currentColor"
                strokeWidth="12"
                fill="transparent"
                strokeDasharray={circumference}
                strokeDashoffset={circumference * (1 - energy / 100)}
                className="text-blue-500 transition-all duration-500"
                strokeLinecap="round"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              {/* 数值变化时逐位滚动；圆环本身仍用原有的描边进度 */}
              <span className="flex items-baseline text-3xl font-black text-[var(--ink-strong)]">
                <NumberTicker value={energy} />
                <span className="text-xl">%</span>
              </span>
              <span className="text-[10px] text-slate-400 font-bold uppercase">
                {MOOD_LABEL[mood]}
              </span>
            </div>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            当前情绪：<span className="text-blue-600 font-bold">{MOOD_LABEL[mood]}</span>
            ，可在右侧面板拖动滑杆或与 DayMind 聊天来更新。
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <MetricCard
          icon={<CheckCircle2 size={18} />}
          label="任务完成率"
          value={stats.rate}
          unit="%"
          hint={`${stats.doneCount} / ${stats.scopedCount} 个任务`}
        />
        <MetricCard
          icon={<Timer size={18} />}
          label="真实专注"
          value={stats.realFocusMinutes}
          unit="分钟"
          hint={
            range === 'week'
              ? `近 7 天 · ${stats.realFocusCount} 次专注`
              : `近 4 周 · ${stats.realFocusCount} 次专注`
          }
        />
        <MetricCard
          icon={<Flame size={18} />}
          label="连续完成"
          value={stats.streak}
          unit="天"
          hint="每天至少完成 1 个任务"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-6 shadow-sm">
          <div className="flex items-center gap-3 mb-4">
            <div className="p-2 bg-blue-100 text-blue-600 rounded-xl">
              <Target size={18} />
            </div>
            <h3 className="font-bold text-[var(--ink-strong)]">任务去向</h3>
          </div>
          {stats.scopedCount === 0 ? (
            <p className="py-10 text-center text-sm text-slate-400">这段时间还没有任务</p>
          ) : (
            <DonutChart
              segments={outcomeSegments}
              label={`任务去向：${range === 'week' ? '近 7 天' : '近 4 周'}`}
              formatValue={(count) => `${count} 个`}
            >
              {/* 这一栏只有卡片三分之一宽，环形图与图例上下排列 */}
              <DonutChartPlot className="max-w-44">
                <DonutChartCenter totalLabel={`共 ${stats.scopedCount} 个任务`} />
              </DonutChartPlot>
              {/* 这一栏较窄：图例只列个数，占比在悬停时显示于圆心 */}
              <DonutChartLegend className="mt-4" renderValue={(segment) => `${segment.value} 个`} />
            </DonutChart>
          )}
          <p className="text-[10px] text-slate-400 mt-4">
            {range === 'week' ? '近 7 天' : '近 4 周'}内的任务，按完成情况与日期归类
          </p>
        </section>

        <section className="md:col-span-2 bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-6 shadow-sm">
          <div className="flex items-center justify-between gap-2 flex-wrap mb-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-indigo-100 text-indigo-600 rounded-xl">
                <Activity size={18} />
              </div>
              <h3 className="font-bold text-[var(--ink-strong)]">近 7 天能量趋势</h3>
            </div>
            <span className="text-[11px] font-bold text-slate-400">
              {moodLogs.length > 0 ? '来自与 AI 对话时的记录' : '暂无记录，与 AI 聊天后生成'}
            </span>
          </div>

          <Sparkline
            data={stats.energyTrend.map((point) => point.energy)}
            labels={stats.energyTrend.map((point) => point.hint)}
            label="近 7 天能量趋势"
            variant="area"
            interactive
            height={132}
            strokeWidth={2}
            color="var(--accent)"
            formatValue={(value) => `${Math.round(value)}%`}
          />
          <div className="mt-3 flex justify-between px-1 text-[10px] font-bold text-slate-400">
            {stats.energyTrend.map((point) => (
              <span key={point.hint}>{point.label}</span>
            ))}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-6 shadow-sm">
          <div className="flex items-center justify-between gap-2 flex-wrap mb-5">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-blue-100 text-blue-600 rounded-xl">
                <CalendarDays size={18} />
              </div>
              <h3 className="font-bold text-[var(--ink-strong)]">12 周专注热力图</h3>
            </div>
            <span className="text-[11px] font-bold text-slate-400">共 {heatmapTotal} 分钟</span>
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="grid grid-rows-7 grid-flow-col gap-1 md:w-max max-md:w-full max-md:auto-cols-fr">
              {heatmap.map((day) => (
                <div
                  key={day.date}
                  title={`${day.date} · ${day.minutes > 0 ? `${day.minutes} 分钟` : '无专注'}`}
                  className={`w-3.5 h-3.5 max-md:h-auto max-md:w-full max-md:aspect-square rounded-[3px] ${HEAT_CLASSES[day.level]} transition-transform hover:scale-125`}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-1.5 mt-3 text-[10px] text-slate-400">
            <span>少</span>
            {HEAT_CLASSES.map((cls) => (
              <span key={cls} className={`w-3 h-3 rounded-[3px] ${cls}`} />
            ))}
            <span>多</span>
          </div>
        </div>

        <div className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-6 shadow-sm">
          <div className="flex items-center gap-3 mb-5">
            <div className="p-2 bg-indigo-100 text-indigo-600 rounded-xl">
              <Clock size={18} />
            </div>
            <h3 className="font-bold text-[var(--ink-strong)]">近 28 天专注时段分布</h3>
          </div>

          <div className="flex items-end justify-between gap-[3px] max-md:gap-[2px] h-32">
            {hourly.map((minutes, hour) => (
              <div key={hour} className="flex-1 min-w-0 h-full flex flex-col items-center justify-end group">
                <div
                  title={`${hour}:00 · ${minutes > 0 ? `${minutes} 分钟` : '无记录'}`}
                  className="w-full rounded-t bg-gradient-to-t from-indigo-500 to-indigo-300 transition-all duration-500 group-hover:brightness-110"
                  style={{
                    height:
                      minutes > 0 ? `${Math.max(6, Math.round((minutes / maxHourly) * 100))}%` : '2px',
                  }}
                />
              </div>
            ))}
          </div>
          <div className="flex justify-between mt-2 text-[9px] font-bold text-slate-400">
            {[0, 6, 12, 18, 23].map((hour) => (
              <span key={hour}>{hour}:00</span>
            ))}
          </div>
          <p className="text-[10px] text-slate-400 mt-3">按专注会话开始时间归入对应小时</p>
        </div>
      </div>

      {habits.length > 0 && (
        <div className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-6 shadow-sm">
          <div className="flex items-center gap-3 mb-5">
            <div className="p-2 bg-emerald-100 text-emerald-600 rounded-xl">
              <Activity size={18} />
            </div>
            <h3 className="font-bold text-[var(--ink-strong)]">各习惯近 30 天完成率</h3>
          </div>

          <div className="space-y-4">
            {habitRates.map(({ habit, rate }) => (
              <div key={habit.id}>
                <div className="flex items-center justify-between gap-3 mb-1.5">
                  <span className="text-sm font-bold text-[var(--ink-strong)] truncate">{habit.name}</span>
                  <span className="shrink-0 text-[11px] font-bold text-slate-400">{rate}%</span>
                </div>
                <div
                  role="progressbar"
                  aria-label={`${habit.name} 近 30 天完成率`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={rate}
                  className="h-2 rounded-full bg-slate-100 overflow-hidden"
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-300 transition-all duration-500"
                    style={{ width: `${rate}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="text-[10px] text-slate-400 mt-4">按最近 30 天打卡天数占比计算</p>
        </div>
      )}

      {activeGoals.length > 0 && (
        <div className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-6 shadow-sm">
          <div className="flex items-center gap-3 mb-5">
            <div className="p-2 bg-blue-100 text-blue-600 rounded-xl">
              <Target size={18} />
            </div>
            <h3 className="font-bold text-slate-700">目标进度</h3>
          </div>

          <div className="space-y-4">
            {activeGoals.map((goal) => {
              const total = goal.taskCount ?? 0;
              const done = goal.completedCount ?? 0;
              const percent = total > 0 ? Math.round((done / total) * 100) : 0;
              return (
                <div key={goal.id}>
                  <div className="flex items-center justify-between gap-3 mb-1.5">
                    <span className="text-sm font-bold text-slate-700 truncate">{goal.title}</span>
                    <span className="shrink-0 text-[11px] font-bold text-slate-400">
                      已完成 {done} / {total} · {percent}%
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`${goal.title} 完成进度`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                    className="h-2 rounded-full bg-slate-100 overflow-hidden"
                  >
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-blue-500 to-blue-300 transition-all duration-500"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-[10px] text-slate-400 mt-4">
            只统计进行中的目标；已完成 / 已归档的目标不在此展示
          </p>
        </div>
      )}
    </div>
  );
}

function MetricCard({
  icon,
  label,
  value,
  unit,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  unit?: string;
  hint: string;
}) {
  return (
    <div className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 shadow-sm flex items-center gap-4">
      <div className="p-2.5 bg-blue-100 text-blue-600 rounded-xl shrink-0">{icon}</div>
      <div className="min-w-0">
        <p className="text-[11px] font-bold text-slate-400 uppercase">{label}</p>
        {/* 数值进入视口时滚动到位，切换统计范围时从旧值滚到新值 */}
        <p className="flex items-baseline text-xl font-black text-[var(--ink-strong)]">
          <NumberTicker value={value} />
          {unit && <span className="ml-1 text-sm font-bold">{unit}</span>}
        </p>
        <p className="text-[10px] text-slate-400 mt-0.5">{hint}</p>
      </div>
    </div>
  );
}
