'use client';
import { useEffect, useRef, useState } from 'react';
import { Square, Timer } from 'lucide-react';
import { FocusSession } from '../types';
import { createFocusSession } from '../../lib/api';
import { useAppStore } from '../store/useAppStore';

const R = 26;
const RING_CIRC = 2 * Math.PI * R;
/** 专注不足 3 秒视为误触，不落库 */
const MIN_SESSION_MS = 3000;

/** 每次专注会话通过 key 重新挂载，内部无需处理会话重置 */
function TimerWidget({ focus, stopFocus }: { focus: FocusSession; stopFocus: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const notifiedRef = useRef(false);

  // 订阅系统时钟：倒计时每秒刷新
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const done = now >= focus.endsAt;
  const remainingMs = Math.max(0, focus.endsAt - now);
  const minutes = String(Math.floor(remainingMs / 60_000)).padStart(2, '0');
  const seconds = String(Math.floor((remainingMs % 60_000) / 1000)).padStart(2, '0');
  const progress = focus.durationMs > 0 ? 1 - remainingMs / focus.durationMs : 0;

  // 结束时落库并关闭会话；落库失败只记日志，不打断交互
  const finish = (completed: boolean) => {
    const startedAtMs = focus.endsAt - focus.durationMs;
    const elapsedMs = completed ? focus.durationMs : Math.max(0, Date.now() - startedAtMs);
    if (elapsedMs >= MIN_SESSION_MS) {
      void createFocusSession({
        taskId: focus.taskId,
        startedAt: new Date(startedAtMs).toISOString(),
        durationMs: elapsedMs,
        completed,
      }).catch((error) => console.error('[focus] save failed', error));
    }
    stopFocus();
  };

  // 结束时发系统通知（外部副作用，只发一次）
  useEffect(() => {
    if (notifiedRef.current || now < focus.endsAt) return;
    notifiedRef.current = true;
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification('专注完成 🎉', {
          body: `「${focus.title}」的专注时间到了，起来活动一下吧`,
        });
      } catch {
        // 通知失败不影响页面
      }
    }
  }, [now, focus.endsAt, focus.title]);

  // 完成后停留 10 秒自动关闭（自然完成）
  useEffect(() => {
    if (!done) return;
    const timeout = setTimeout(() => finish(true), 10_000);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  return (
    <div
      role="timer"
      aria-label={`专注中：${focus.title}`}
      className="fixed right-4 bottom-[calc(var(--dm-tabbar-total)_+_0.75rem)] z-[45] max-w-[calc(100vw_-_2rem)] md:right-6 md:bottom-6 md:max-w-none bg-white/90 backdrop-blur-xl border border-white shadow-xl rounded-[24px] pl-4 pr-2 py-2.5 flex items-center gap-3 animate-in fade-in slide-in-from-bottom-2 duration-300"
    >
      {done ? (
        <span className="flex items-center gap-2 text-sm font-bold text-green-600 py-1.5">
          <Timer size={18} /> 专注完成，休息一下吧 🎉
        </span>
      ) : (
        <>
          <svg viewBox="0 0 64 64" className="w-10 h-10 -rotate-90 shrink-0" aria-hidden="true">
            <circle cx="32" cy="32" r={R} fill="none" stroke="var(--line)" strokeWidth="6" />
            <circle
              cx="32"
              cy="32"
              r={R}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={RING_CIRC}
              strokeDashoffset={RING_CIRC * (1 - progress)}
              className="transition-[stroke-dashoffset] duration-1000 ease-linear"
            />
          </svg>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-slate-400 truncate max-w-[150px]">
              专注 · {focus.title}
            </p>
            <p className="text-lg font-extrabold text-blue-900 tabular-nums leading-tight">
              {minutes}:{seconds}
            </p>
          </div>
        </>
      )}
      <button
        type="button"
        aria-label={done ? '关闭提醒' : '停止专注'}
        onClick={() => finish(done)}
        className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 transition-colors"
      >
        <Square size={14} />
      </button>
    </div>
  );
}

export default function FocusTimer() {
  const focus = useAppStore((state) => state.focus);
  const stopFocus = useAppStore((state) => state.stopFocus);
  if (!focus) return null;
  return <TimerWidget key={focus.endsAt} focus={focus} stopFocus={stopFocus} />;
}
