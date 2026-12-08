'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Sparkles, X } from 'lucide-react';
import { fetchConflicts, rescheduleDay } from '../../lib/api';
import { useAppStore } from '../store/useAppStore';
import type { RescheduleResult, TaskConflict } from '../types';

interface RescheduleDialogProps {
  date: string;
  onClose: () => void;
}

/** YYYY-MM-DD → “11 月 25 日”，解析失败时原样返回 */
function formatDayLabel(dateKey: string): string {
  const [, month, day] = dateKey.split('-');
  if (!month || !day) return dateKey;
  return `${Number(month)} 月 ${Number(day)} 日`;
}

export default function RescheduleDialog({ date, onClose }: RescheduleDialogProps) {
  const tasks = useAppStore((state) => state.tasks);

  const [conflicts, setConflicts] = useState<TaskConflict[]>([]);
  const [checking, setChecking] = useState(true);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [result, setResult] = useState<RescheduleResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const titleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const task of tasks) map.set(task.id, task.title);
    return map;
  }, [tasks]);

  const titleOf = useCallback(
    (id: string) => titleById.get(id) ?? '未知任务',
    [titleById],
  );

  // 打开即预检，状态只在 await 之后写入
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const data = await fetchConflicts(date);
        if (!alive) return;
        setConflicts(data.conflicts);
        setCheckError(null);
      } catch (cause) {
        if (!alive) return;
        setConflicts([]);
        setCheckError(cause instanceof Error ? cause.message : '冲突预检失败');
      } finally {
        if (alive) setChecking(false);
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [date]);

  const runPrecheck = async () => {
    setChecking(true);
    setCheckError(null);
    try {
      const data = await fetchConflicts(date);
      setConflicts(data.conflicts);
    } catch (cause) {
      setConflicts([]);
      setCheckError(cause instanceof Error ? cause.message : '冲突预检失败');
    } finally {
      setChecking(false);
    }
  };

  // 焦点落到标题；关闭时还给触发按钮
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    headingRef.current?.focus();
    return () => previous?.focus();
  }, []);

  // Escape 关闭；Tab 在对话框内循环
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (
        event.shiftKey &&
        (document.activeElement === first || !dialog.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleReschedule = async () => {
    if (running) return;
    setRunning(true);
    setError(null);
    try {
      const data = await rescheduleDay(date);
      setResult(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '重新安排失败，请稍后重试');
    } finally {
      setRunning(false);
    }
  };

  const handleDone = async () => {
    if (finishing) return;
    setFinishing(true);
    try {
      await useAppStore.getState().bootstrap();
    } finally {
      onClose();
    }
  };

  const isEmptyResult =
    !!result &&
    result.moved.length === 0 &&
    result.overflow.length === 0 &&
    result.reasons.length === 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/30 backdrop-blur-sm animate-in fade-in duration-200"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reschedule-dialog-title"
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto scrollbar-hide bg-white rounded-[32px] shadow-2xl p-6 animate-in zoom-in-95 duration-200"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3
              id="reschedule-dialog-title"
              ref={headingRef}
              tabIndex={-1}
              className="text-lg font-bold text-[var(--ink-strong)] outline-none"
            >
              重新安排 · {formatDayLabel(date)}
            </h3>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              检查时间重叠，把可移动的任务顺延到空闲时段，固定日程保持不动。
            </p>
          </div>
          <button
            type="button"
            aria-label="关闭重新安排"
            onClick={onClose}
            className="shrink-0 p-2 bg-slate-100 rounded-full hover:bg-slate-200 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* 冲突预检 */}
        <section className="mt-5" aria-label="冲突预检结果">
          {checking ? (
            <p className="flex items-center gap-2 text-xs font-semibold text-slate-500">
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              正在检查时间冲突…
            </p>
          ) : checkError ? (
            <div className="rounded-2xl border border-rose-100 bg-rose-50/70 px-3 py-2.5" role="alert">
              <p className="text-xs font-semibold text-rose-600">冲突预检失败：{checkError}</p>
              <button
                type="button"
                onClick={() => void runPrecheck()}
                className="mt-1 text-[11px] font-bold text-rose-500 underline hover:text-rose-600"
              >
                重新检查
              </button>
            </div>
          ) : conflicts.length === 0 ? (
            <p className="flex items-center gap-2 text-xs font-semibold text-emerald-600">
              <CheckCircle2 size={14} aria-hidden="true" />
              未发现时间重叠
            </p>
          ) : (
            <div>
              <p className="flex items-center gap-1.5 text-xs font-bold text-rose-500">
                <AlertTriangle size={13} aria-hidden="true" />
                发现 {conflicts.length} 处冲突
              </p>
              <ul className="mt-2 space-y-1.5">
                {conflicts.map((conflict) => (
                  <li
                    key={`${conflict.a}-${conflict.b}-${conflict.at}`}
                    className="rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-medium leading-relaxed text-rose-600"
                  >
                    {titleOf(conflict.a)} 与 {titleOf(conflict.b)} 在 {conflict.at} 重叠{' '}
                    {conflict.overlapMinutes} 分钟
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {!result && !checking && (
          <button
            type="button"
            onClick={() => void handleReschedule()}
            disabled={running}
            aria-busy={running}
            className="mt-5 w-full flex items-center justify-center gap-2 bg-blue-500 hover:bg-blue-600 disabled:opacity-60 disabled:cursor-not-allowed text-[var(--on-accent)] font-bold py-3 rounded-2xl transition-all shadow-lg shadow-blue-200"
          >
            {running ? (
              <>
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                重排中…
              </>
            ) : (
              <>
                <Sparkles size={16} aria-hidden="true" />
                一键重新安排
              </>
            )}
          </button>
        )}

        {error && (
          <p className="mt-3 text-xs font-semibold text-rose-500" role="alert">
            {error}
          </p>
        )}

        {/* 结果 */}
        {result && (
          <div className="mt-5 space-y-4" aria-live="polite">
            {isEmptyResult ? (
              <p className="flex items-center gap-2 rounded-2xl bg-emerald-50 px-3 py-2.5 text-xs font-bold text-emerald-600">
                <CheckCircle2 size={14} aria-hidden="true" />
                当前安排不需要调整
              </p>
            ) : (
              <>
                {result.moved.length > 0 && (
                  <section aria-label="已调整任务">
                    <h4 className="text-xs font-bold text-slate-500">已调整</h4>
                    <ul className="mt-2 space-y-1.5">
                      {result.moved.map((item) => (
                        <li
                          key={item.id}
                          className="rounded-xl bg-blue-50/70 px-3 py-2 text-[11px] font-semibold text-slate-600"
                        >
                          <span className="text-blue-600 tabular-nums">
                            {item.from} → {item.to}
                          </span>{' '}
                          <span className="text-slate-700">{item.title}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {result.overflow.length > 0 && (
                  <section aria-label="顺延到次日的任务">
                    <h4 className="text-xs font-bold text-slate-500">移到明天</h4>
                    <ul className="mt-2 space-y-1.5">
                      {result.overflow.map((item) => (
                        <li
                          key={item.id}
                          className="rounded-xl bg-amber-50/70 px-3 py-2 text-[11px] font-semibold text-slate-600"
                        >
                          <span className="text-slate-700">{item.title}</span>
                          <span className="mx-1 text-slate-400">→</span>
                          <span className="text-amber-600 tabular-nums">
                            {formatDayLabel(item.toDate)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {result.reasons.length > 0 && (
                  <section aria-label="调整原因">
                    <h4 className="text-xs font-bold text-slate-500">原因</h4>
                    <ul className="mt-2 space-y-1">
                      {result.reasons.map((reason, index) => (
                        <li
                          key={`${reason}-${index}`}
                          className="flex gap-1.5 text-[11px] leading-relaxed text-slate-500"
                        >
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          {reason}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
          </div>
        )}

        <div className="mt-6 flex justify-end">
          {result ? (
            <button
              type="button"
              onClick={() => void handleDone()}
              disabled={finishing}
              aria-busy={finishing}
              className="flex items-center gap-1.5 bg-blue-500 hover:bg-blue-600 disabled:opacity-60 text-[var(--on-accent)] text-sm font-bold px-6 py-2.5 rounded-2xl transition-colors shadow-lg shadow-blue-200"
            >
              {finishing && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
              {finishing ? '刷新中…' : '完成'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="bg-slate-100 hover:bg-slate-200 text-slate-600 text-sm font-bold px-6 py-2.5 rounded-2xl transition-colors"
            >
              取消
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
