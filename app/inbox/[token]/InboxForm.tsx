'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Link2Off, Loader2, Sparkles } from 'lucide-react';
import { ApiError, captureToInbox } from '@/lib/api';
import { todayKey } from '@/lib/date';

const TITLE_MAX = 80;
/** 成功后先给个确认，再自动回到可录入状态，方便连着记几条 */
const SUCCESS_RESET_MS = 3000;

export default function InboxForm({ token }: { token: string }) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(() => todayKey());
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const value = title.trim();
    if (busy || !value) return;

    setError(null);
    setSaved(false);
    setBusy(true);
    try {
      await captureToInbox(token, { title: value, date });
      setTitle('');
      setSaved(true);
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => {
        setSaved(false);
        textareaRef.current?.focus();
      }, SUCCESS_RESET_MS);
    } catch (cause) {
      // 令牌失效是终态：不再给重试按钮，避免用户反复提交
      if (cause instanceof ApiError && cause.code === 'INBOX_TOKEN_INVALID') {
        setExpired(true);
        setError('这个链接已失效，请在 DayMind 设置页重新生成');
        return;
      }
      setError(cause instanceof Error ? cause.message : '提交失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh md:min-h-screen w-full flex items-center justify-center overflow-y-auto px-4 pt-[calc(1rem+var(--dm-safe-top))] pb-[calc(1rem+var(--dm-safe-bottom))] md:p-4 bg-[var(--app-bg)] font-sans text-slate-800">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-3 mb-6 px-2">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-blue-500 to-indigo-500 text-[var(--on-accent)] flex items-center justify-center shadow-md">
            <Sparkles size={20} />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-[var(--ink-strong)]">DayMind</h1>
            <p className="text-[11px] font-semibold text-slate-400 tracking-widest uppercase">
              Quick Capture
            </p>
          </div>
        </div>

        <div className="bg-white/70 backdrop-blur-3xl border border-white shadow-lg rounded-[32px] p-6 sm:p-8">
          <h2 className="text-lg font-extrabold text-[var(--ink-strong)] mb-1">存到 DayMind</h2>

          {expired ? (
            <div className="mt-4 flex items-start gap-3 rounded-2xl bg-rose-50 border border-rose-100 p-4">
              <Link2Off size={18} className="shrink-0 mt-0.5 text-rose-500" />
              <div>
                <p role="alert" className="text-sm font-bold text-rose-600 leading-relaxed">
                  这个链接已失效，请在 DayMind 设置页重新生成
                </p>
                <p className="text-[11px] text-rose-400 mt-1 leading-relaxed">
                  重新生成后旧链接会立刻停用。
                </p>
              </div>
            </div>
          ) : (
            <>
              <p className="text-xs text-slate-400 mb-5 leading-relaxed">
                一句话记下要做的事，自动进入你的任务清单。
              </p>

              <form onSubmit={handleSubmit} className="space-y-4">
                <label className="block">
                  <span className="text-xs font-bold text-slate-500">要做什么</span>
                  <div className="relative mt-1.5">
                    <textarea
                      ref={textareaRef}
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      rows={3}
                      maxLength={TITLE_MAX}
                      autoFocus
                      placeholder="明天下午三点交材料"
                      aria-label="要做什么"
                      className="w-full resize-none bg-white/80 border border-slate-200 rounded-2xl px-3.5 py-3 text-base text-slate-700 leading-relaxed outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-50 transition-colors"
                    />
                    <span className="absolute right-3 bottom-2 text-[10px] font-semibold text-slate-300">
                      {title.length}/{TITLE_MAX}
                    </span>
                  </div>
                </label>

                <label className="block">
                  <span className="text-xs font-bold text-slate-500">加到哪天</span>
                  <input
                    type="date"
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    aria-label="加到哪天"
                    className="mt-1.5 w-full bg-white/80 border border-slate-200 rounded-2xl px-3.5 py-3 text-base text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-50 transition-colors"
                  />
                </label>

                {saved && (
                  <p
                    role="status"
                    className="flex items-center gap-1.5 text-xs font-bold text-emerald-600"
                  >
                    <CheckCircle2 size={14} /> 已加入 DayMind，可以继续记下一条
                  </p>
                )}
                {error && (
                  <p role="alert" className="text-xs font-bold text-rose-500 leading-relaxed break-words">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={busy || !title.trim()}
                  className="w-full min-h-[48px] bg-blue-600 text-[var(--on-accent)] py-3.5 rounded-2xl text-base font-bold flex items-center justify-center gap-2 hover:bg-blue-700 active:scale-[0.99] transition-[background-color,transform] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {busy ? <Loader2 size={18} className="animate-spin" /> : null}
                  {busy ? '正在保存…' : '存到 DayMind'}
                </button>
              </form>
            </>
          )}
        </div>

        <p className="text-center text-[11px] text-slate-400 mt-6 leading-relaxed">
          这个页面只写入任务，不显示也不修改你的账号
        </p>
      </div>
    </div>
  );
}
