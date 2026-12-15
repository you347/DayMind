'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Loader2, PenLine } from 'lucide-react';
import { fetchJournal, saveJournal } from '../../../lib/api';
import { shiftDateKey, todayKey, weekdayLabel } from '../../../lib/date';
import { MOODS } from '../../../lib/schemas';
import { Mood } from '../../types';
import { useAppStore } from '../../store/useAppStore';

const MAX_CONTENT = 5000;

const MOOD_META: Record<Mood, { label: string; emoji: string }> = {
  happy: { label: '开心', emoji: '😄' },
  sad: { label: '难过', emoji: '😔' },
  anxious: { label: '焦虑', emoji: '😰' },
  tired: { label: '疲惫', emoji: '😪' },
  focused: { label: '专注', emoji: '🎯' },
  peaceful: { label: '平静', emoji: '🌿' },
};

/** 一次编辑的全部字段，用于判断是否有未保存改动 */
interface Snapshot {
  content: string;
  mood: Mood | null;
  energy: number;
}

/** 把日期键渲染成「今天 / 昨天 / 明天 / X月X日」 */
function dateHeadline(date: string, today: string): string {
  if (date === today) return '今天';
  if (date === shiftDateKey(today, -1)) return '昨天';
  if (date === shiftDateKey(today, 1)) return '明天';
  const [, month, day] = date.split('-').map(Number);
  return `${month}月${day}日`;
}

export default function JournalView() {
  // 命令面板搜索跳转过来时，直接以目标日期作为初始日期，避免先加载今天再切一次
  const [date, setDate] = useState(() => useAppStore.getState().journalTargetDate ?? todayKey());
  const [content, setContent] = useState('');
  const [mood, setMood] = useState<Mood | null>(null);
  const [energy, setEnergy] = useState(75);
  const [baseline, setBaseline] = useState<Snapshot>({ content: '', mood: null, energy: 75 });
  /** 已加载完成的日期；与当前 date 不一致即视为加载中 */
  const [loadedDate, setLoadedDate] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<{ date: string; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [saveError, setSaveError] = useState<{ date: string; message: string } | null>(null);
  const [showSaved, setShowSaved] = useState(false);

  // 偏好里的心情/能量只作为「今天还没写」时的显示默认值，不自动保存
  const defaultsAppliedRef = useRef(false);

  const today = todayKey();
  const loading = loadedDate !== date;
  const dirty =
    content !== baseline.content || mood !== baseline.mood || energy !== baseline.energy;

  // 读取指定日期的日记；日期切换期间丢弃过期响应
  useEffect(() => {
    let alive = true;

    fetchJournal(date)
      .then(({ entry }) => {
        if (!alive) return;
        const useDefaults =
          date === todayKey() && !defaultsAppliedRef.current && entry.content.trim() === '';
        // 取当下的偏好值：bootstrap 可能比本视图挂载更晚完成
        const meta = useAppStore.getState();
        const nextMood = entry.mood ?? (useDefaults ? meta.mood : null);
        const nextEnergy = entry.energy ?? (useDefaults ? meta.energy : 50);
        if (useDefaults) defaultsAppliedRef.current = true;

        setContent(entry.content);
        setMood(nextMood);
        setEnergy(nextEnergy);
        setBaseline({ content: entry.content, mood: nextMood, energy: nextEnergy });
        setLoadError(null);
        setLoadedDate(date);
      })
      .catch((error) => {
        if (!alive) return;
        // 读取失败时清空编辑区，避免把上一天的文字误存到这一天
        setContent('');
        setMood(null);
        setEnergy(50);
        setBaseline({ content: '', mood: null, energy: 50 });
        setLoadError({
          date,
          message: error instanceof Error ? error.message : '日记读取失败，请稍后重试',
        });
        // 失败也标记为已加载，让界面可继续操作/重试其他日期
        setLoadedDate(date);
      });

    return () => {
      alive = false;
    };
  }, [date]);

  // 「已保存」只停留 2 秒
  useEffect(() => {
    if (!showSaved) return;
    const timer = window.setTimeout(() => setShowSaved(false), 2000);
    return () => window.clearTimeout(timer);
  }, [showSaved]);

  const persist = useCallback(async (targetDate: string, snapshot: Snapshot): Promise<boolean> => {
    setSaving(true);
    setSaveError(null);
    try {
      const { entry } = await saveJournal({
        date: targetDate,
        content: snapshot.content,
        mood: snapshot.mood,
        energy: snapshot.energy,
      });
      setBaseline({
        content: entry.content,
        mood: entry.mood,
        energy: entry.energy ?? snapshot.energy,
      });
      setShowSaved(true);
      return true;
    } catch (error) {
      setSaveError({
        date: targetDate,
        message: error instanceof Error ? error.message : '日记保存失败，请稍后重试',
      });
      return false;
    } finally {
      setSaving(false);
    }
  }, []);

  /** 切日期前先把未保存的内容写一次，保存失败就不切走，避免丢字 */
  const goToDate = useCallback(
    async (next: string) => {
      if (next === date || switching || saving || loading) return;
      setSwitching(true);
      try {
        if (dirty && !(await persist(date, { content, mood, energy }))) return;
        // 先清空当前正文，等目标日期的数据回来再填，避免短暂串写
        setContent('');
        setMood(null);
        setEnergy(50);
        setBaseline({ content: '', mood: null, energy: 50 });
        setDate(next);
      } finally {
        setSwitching(false);
      }
    },
    [date, switching, saving, loading, dirty, persist, content, mood, energy],
  );

  const handleSave = () => {
    if (saving || switching || loading) return;
    void persist(date, { content, mood, energy });
  };

  // 命令面板请求打开某一天的日记。
  // 视图已经挂载时，通过订阅全局状态来切换日期：回调由状态变更触发，拿到的是最近一次渲染里的 goToDate；
  // 挂载时已经直接采用目标日期的，只需要把请求清掉
  useEffect(() => {
    const initial = useAppStore.getState();
    if (initial.journalTargetDate && initial.journalTargetDate === date) {
      initial.clearJournalTargetDate();
    }

    const unsubscribe = useAppStore.subscribe((state, previous) => {
      const target = state.journalTargetDate;
      if (!target || target === previous.journalTargetDate) return;
      state.clearJournalTargetDate();
      void goToDate(target);
    });
    return unsubscribe;
  }, [date, goToDate]);

  const headline = useMemo(() => dateHeadline(date, today), [date, today]);
  const isToday = date === today;
  const busy = loading || saving || switching;
  // 错误只在它所属的日期下展示，避免切换日期后还挂着上一天的提示
  const activeError =
    saveError?.date === date
      ? saveError.message
      : loadError?.date === date
        ? loadError.message
        : null;

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col gap-5 p-4 md:p-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <header className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-extrabold text-[var(--ink-strong)] flex items-center gap-2">
            <PenLine size={22} className="text-blue-500" /> 每日日记
          </h2>
          <p className="text-slate-500 text-sm mt-1">
            {isToday ? '今天发生了什么？慢慢写，不用赶。' : '回头看看这一天，也是一次温柔的整理。'}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="前一天"
            onClick={() => void goToDate(shiftDateKey(date, -1))}
            disabled={busy}
            className="inline-flex min-h-11 min-w-11 items-center justify-center p-2 rounded-xl bg-white/70 border border-white text-slate-400 hover:text-blue-600 hover:bg-white transition-colors disabled:opacity-50 md:min-h-0 md:min-w-0"
          >
            <ChevronLeft size={18} />
          </button>
          <div className="min-w-[104px] text-center">
            <div className="text-sm font-extrabold text-slate-700">{headline}</div>
            <div className="text-[11px] font-semibold text-slate-400">
              {date} {weekdayLabel(date)}
            </div>
          </div>
          <button
            type="button"
            aria-label="后一天"
            onClick={() => void goToDate(shiftDateKey(date, 1))}
            disabled={busy}
            className="inline-flex min-h-11 min-w-11 items-center justify-center p-2 rounded-xl bg-white/70 border border-white text-slate-400 hover:text-blue-600 hover:bg-white transition-colors disabled:opacity-50 md:min-h-0 md:min-w-0"
          >
            <ChevronRight size={18} />
          </button>
          <button
            type="button"
            onClick={() => void goToDate(todayKey())}
            disabled={busy || isToday}
            className="ml-1 inline-flex min-h-11 items-center justify-center text-xs font-bold px-4 py-2 rounded-xl bg-blue-600 text-[var(--on-accent)] hover:bg-blue-700 transition-colors disabled:bg-slate-200 disabled:text-slate-400 md:min-h-0"
          >
            今天
          </button>
        </div>
      </header>

      <section className="flex-1 min-h-0 flex flex-col gap-4 bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[28px] p-5 sm:p-6 shadow-sm">
        <div className="flex-1 min-h-0 flex flex-col gap-2">
          <label htmlFor="journal-content" className="sr-only">
            日记正文
          </label>
          <textarea
            id="journal-content"
            value={content}
            onChange={(event) => setContent(event.target.value)}
            maxLength={MAX_CONTENT}
            disabled={loading}
            aria-busy={loading}
            placeholder="今天发生了什么？有什么想记住的？"
            className="flex-1 min-h-[200px] w-full resize-none rounded-[20px] bg-white/70 border border-white px-5 py-4 text-base leading-7 text-slate-700 outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-50 transition-colors placeholder:text-slate-300 disabled:opacity-60 md:text-sm"
          />
          <div className="flex items-center justify-between gap-3 px-1">
            <span role="status" aria-live="polite" className="text-xs font-bold text-green-600 min-h-[16px]">
              {saving ? '保存中…' : showSaved ? (
                <span className="inline-flex items-center gap-1">
                  <Check size={13} /> 已保存
                </span>
              ) : (
                ''
              )}
            </span>
            <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
              {content.length} / {MAX_CONTENT}
            </span>
          </div>
        </div>

        <div>
          <div className="text-xs font-bold text-slate-500 mb-2">今天的心情</div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="心情选择">
            {MOODS.map((value) => {
              const active = mood === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMood(active ? null : value)}
                  disabled={loading}
                  className={`flex min-h-11 items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all active:scale-95 disabled:opacity-50 md:min-h-0 ${
                    active
                      ? 'bg-blue-600 text-[var(--on-accent)] border-blue-600 shadow-sm'
                      : 'bg-slate-50 text-slate-500 border-slate-100 hover:bg-white hover:border-blue-200'
                  }`}
                >
                  <span aria-hidden="true">{MOOD_META[value].emoji}</span>
                  {MOOD_META[value].label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="journal-energy" className="text-xs font-bold text-slate-500">
              能量
            </label>
            <span className="text-xs font-extrabold text-blue-600 tabular-nums">{energy}</span>
          </div>
          <input
            id="journal-energy"
            type="range"
            min={0}
            max={100}
            step={1}
            value={energy}
            onChange={(event) => setEnergy(Number(event.target.value))}
            disabled={loading}
            className="w-full accent-blue-600 disabled:opacity-50"
          />
        </div>

        <div className="flex flex-col items-stretch gap-3 pt-1 md:flex-row md:items-center md:justify-between">
          <p role="alert" className="text-xs font-bold text-rose-500 min-h-[16px]">
            {activeError ?? ''}
          </p>
          <button
            type="button"
            onClick={handleSave}
            disabled={busy}
            className="flex min-h-11 w-full items-center justify-center gap-1.5 bg-blue-600 text-[var(--on-accent)] text-xs font-bold px-5 py-2.5 rounded-xl hover:bg-blue-700 transition-colors disabled:opacity-50 md:min-h-0 md:w-auto"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            {saving ? '保存中…' : '保存日记'}
          </button>
        </div>
      </section>
    </div>
  );
}
