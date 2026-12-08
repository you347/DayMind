'use client';
import { useEffect, useMemo, useState } from 'react';
import { Check, ShieldAlert, X } from 'lucide-react';
import { ThinkingOrb } from 'thinking-orbs';
import type { ChatPending, ChatPendingOp } from '../types';

interface ChatPreviewCardProps {
  pending: ChatPending;
  onConfirm: () => void;
  onCancel: () => void;
  /** 确认执行中：按钮进入 loading 并禁用 */
  busy: boolean;
  /** 非致命错误（如网络失败），卡片保留可重试；过期/失效由父组件直接清空卡片 */
  error?: string | null;
}

const KIND_ORDER: ChatPendingOp['kind'][] = ['create', 'update', 'delete', 'check'];

const KIND_STYLE: Record<
  ChatPendingOp['kind'],
  { label: string; badge: string; dot: string }
> = {
  create: { label: '新增', badge: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  update: { label: '修改', badge: 'bg-blue-50 text-blue-700', dot: 'bg-blue-500' },
  delete: { label: '删除', badge: 'bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
  check: { label: '打卡', badge: 'bg-purple-50 text-purple-700', dot: 'bg-purple-500' },
};

/**
 * AI 改动预览卡：confirm=always 时把待执行内容先摊开给用户看，
 * 确认后才调 /api/chat（带 previewId）真正落库。
 */
export default function ChatPreviewCard({
  pending,
  onConfirm,
  onCancel,
  busy,
  error,
}: ChatPreviewCardProps) {
  const [expired, setExpired] = useState(() => Date.now() >= Date.parse(pending.expiresAt));

  useEffect(() => {
    const tick = () => setExpired(Date.now() >= Date.parse(pending.expiresAt));
    tick();
    const timer = setInterval(tick, 15_000);
    return () => clearInterval(timer);
  }, [pending.expiresAt]);

  // 习惯本质上也是「新增」，并进新增组一起展示
  const groups = useMemo(
    () =>
      KIND_ORDER.map((kind) => ({
        kind,
        items: [
          ...pending.ops.filter((op) => op.kind === kind).map((op) => op.summary),
          ...(kind === 'create'
            ? pending.habits.map((habit) => `新建习惯「${habit.name}」`)
            : []),
        ],
      })).filter((group) => group.items.length > 0),
    [pending.ops, pending.habits],
  );

  const total = pending.ops.length + pending.habits.length;

  return (
    <section
      role="group"
      aria-label="AI 改动预览"
      aria-busy={busy}
      className="self-start ml-14 w-[calc(100%-3.5rem)] max-w-[85%] rounded-[24px] border border-blue-100 bg-white/90 backdrop-blur-xl shadow-sm overflow-hidden animate-in fade-in slide-in-from-bottom-1 duration-200"
    >
      <header className="flex items-center gap-2 px-5 py-3.5 bg-blue-50/70 border-b border-blue-100">
        <ShieldAlert size={16} className="text-blue-600" aria-hidden="true" />
        <h3 className="text-sm font-bold text-slate-700">执行前确认</h3>
        <span className="text-[11px] text-slate-400">
          {total > 0 ? `共 ${total} 项改动` : pending.plan ? '整日重排' : ''}
        </span>
      </header>

      <div className="px-5 py-4 space-y-4 max-h-80 overflow-y-auto">
        {groups.map((group) => {
          const style = KIND_STYLE[group.kind];
          return (
            <div key={group.kind} className="space-y-2">
              <div className="flex items-center gap-2">
                <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${style.badge}`}
                >
                  {style.label}
                </span>
              </div>
              <ul className="space-y-1.5">
                {group.items.map((item, index) => (
                  <li
                    key={`${group.kind}-${index}`}
                    className="text-[13px] text-slate-600 leading-relaxed"
                  >
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}

        {pending.plan && pending.plan.length > 0 && (
          <div className="space-y-2 pt-1 border-t border-slate-100">
            <p className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 inline-block">
              将重排为
            </p>
            <ul className="space-y-1.5">
              {pending.plan.map((task) => (
                <li key={task.id} className="flex items-baseline gap-2 text-[13px] text-slate-600">
                  <span className="tabular-nums text-slate-400 shrink-0">{task.time}</span>
                  <span className="truncate">{task.title}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {expired && (
        <p className="px-5 pb-3 text-[12px] text-amber-600" role="status">
          预览已过期，请重新生成
        </p>
      )}

      {error && (
        <p className="px-5 pb-3 text-[12px] text-rose-600" role="alert">
          {error}
        </p>
      )}

      <footer className="flex items-center gap-2 px-5 py-3.5 border-t border-slate-100 bg-slate-50/60">
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy || expired}
          aria-label="确认执行 AI 改动"
          className="flex items-center gap-1.5 bg-blue-600 text-[var(--on-accent)] text-[13px] font-bold px-4 py-2 rounded-xl shadow-sm hover:bg-blue-700 active:scale-[0.98] transition-[background-color,transform] duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {busy ? (
            <ThinkingOrb state="solving" size={20} aria-hidden="true" />
          ) : (
            <Check size={14} aria-hidden="true" />
          )}
          {busy ? '执行中…' : '确认执行'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          aria-label="取消本次 AI 改动"
          className="flex items-center gap-1.5 text-slate-500 text-[13px] font-bold px-4 py-2 rounded-xl hover:bg-white hover:text-slate-700 active:scale-[0.98] transition-[background-color,color,transform] duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <X size={14} aria-hidden="true" />
          取消
        </button>
      </footer>
    </section>
  );
}
