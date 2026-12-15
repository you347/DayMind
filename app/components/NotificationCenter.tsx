'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, BellOff, Check, CheckCheck, X } from 'lucide-react';
import {
  dismissNotification,
  fetchNotificationCenter,
  type NotificationCenterItem,
} from '../../lib/api';
import { useAppStore } from '../store/useAppStore';

const LEVEL_DOT: Record<NotificationCenterItem['level'], string> = {
  info: 'bg-sky-400',
  success: 'bg-emerald-400',
  warning: 'bg-amber-400',
};

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

/**
 * 通知中心面板：最近 30 条、已读/未读区分、单条或全部标记已读、空状态。
 * embedded 为 true 时不带遮罩、铺满父容器，用在灵动岛的面板里——
 * 悬浮窗只有岛那么大，全屏浮层会在窗口里被裁掉。
 */
export default function NotificationCenter({
  onClose,
  embedded = false,
}: {
  onClose: () => void;
  embedded?: boolean;
}) {
  const markAllRead = useAppStore((state) => state.markAllRead);

  const [items, setItems] = useState<NotificationCenterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchNotificationCenter();
      setItems(data.notifications);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '读取通知失败');
    } finally {
      setLoading(false);
    }
  }, []);

  // 推迟到宏任务执行：load 会同步 setLoading，放在 effect 体内会触发级联渲染
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const unread = useMemo(() => items.filter((item) => !item.read).length, [items]);

  // 嵌在灵动岛面板里时字要大一号：岛上的文字不小于 12px，一眼能看清；主应用里保持原来的尺寸
  const text = embedded
    ? {
        badge: 'px-2 py-0.5 text-[11px]',
        action: 'px-3 py-1 text-[12px]',
        title: 'text-[13px]',
        time: 'text-[12px]',
        body: 'text-[12px]',
        mark: 'px-2.5 py-1 text-[12px]',
      }
    : {
        badge: 'px-1.5 py-0.5 text-[10px]',
        action: 'px-2.5 py-1 text-[11px]',
        title: 'text-[12.5px]',
        time: 'text-[10px]',
        body: 'text-[11px]',
        mark: 'px-2 py-0.5 text-[10px]',
      };

  const handleMarkOne = async (item: NotificationCenterItem) => {
    if (item.read || busyId) return;
    const previous = items;
    setBusyId(item.id);
    setError(null);
    setItems((rows) => rows.map((row) => (row.id === item.id ? { ...row, read: true } : row)));
    try {
      await dismissNotification(item.id);
    } catch (cause) {
      setItems(previous);
      setError(cause instanceof Error ? cause.message : '标记失败，请重试');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAll = async () => {
    if (markingAll || unread === 0) return;
    const previous = items;
    setMarkingAll(true);
    setError(null);
    setItems((rows) => rows.map((row) => ({ ...row, read: true })));
    try {
      await markAllRead();
    } catch (cause) {
      setItems(previous);
      setError(cause instanceof Error ? cause.message : '标记失败，请重试');
    } finally {
      setMarkingAll(false);
    }
  };

  const panel = (
    <>
      <div
        className={
          embedded
            ? 'flex shrink-0 items-center justify-between gap-2 px-4 pb-2 pt-3'
            : 'flex items-center justify-between gap-2 border-b border-white/10 px-5 pt-[calc(1rem_+_var(--dm-safe-top))] pb-3 md:pt-4'
        }
      >
        <div className="flex items-center gap-2">
          <Bell size={16} className="text-white/70" />
          <span className="text-[14px] font-bold">通知中心</span>
          {unread > 0 && (
            <span className={`rounded-full bg-rose-500/90 font-bold leading-none text-white ${text.badge}`}>
              {unread} 未读
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              void handleMarkAll();
            }}
            disabled={markingAll || unread === 0}
            className={`flex items-center gap-1 rounded-full border border-white/15 font-semibold text-white/75 transition-colors hover:bg-white/10 disabled:opacity-40 ${text.action}`}
          >
            <CheckCheck size={12} /> 全部已读
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onClose();
            }}
            aria-label="关闭"
            className="rounded-full p-1.5 text-white/55 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div
        className={
          embedded
            ? 'scrollbar-hide min-h-0 flex-1 overflow-y-auto px-3 pb-1 pt-1'
            : 'min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-[var(--dm-safe-bottom)] md:pb-3'
        }
      >
        {loading && <p className="py-16 text-center text-[12px] text-white/45">正在加载通知…</p>}

        {!loading && error && (
          <p role="alert" className="py-4 text-center text-[12px] text-rose-300">
            {error}
          </p>
        )}

        {!loading && items.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-white/35">
            <BellOff size={28} />
            <p className="text-[12px]">暂无通知</p>
          </div>
        )}

        <ul className="space-y-1.5">
          {items.map((item) => (
            <li
              key={item.id}
              className={`rounded-xl border px-3 py-2.5 transition-colors ${
                item.read
                  ? 'border-white/5 bg-white/[0.02]'
                  : 'border-white/10 bg-white/[0.06]'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                    item.read ? 'bg-white/20' : LEVEL_DOT[item.level]
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`truncate ${
                        item.read ? `font-medium text-white/60 ${text.title}` : `font-bold text-white ${text.title}`
                      }`}
                    >
                      {item.title}
                    </span>
                    <span className={`ml-auto shrink-0 tabular-nums text-white/35 ${text.time}`}>
                      {formatTime(item.createdAt)}
                    </span>
                  </div>
                  {item.body && (
                    <p
                      className={`mt-0.5 line-clamp-2 leading-relaxed ${
                        item.read ? `text-white/40 ${text.body}` : `text-white/70 ${text.body}`
                      }`}
                    >
                      {item.body}
                    </p>
                  )}
                  {!item.read && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleMarkOne(item);
                      }}
                      disabled={busyId === item.id}
                      className={`mt-1.5 flex items-center gap-1 rounded-full bg-white/10 font-semibold text-white/75 transition-colors hover:bg-white/20 disabled:opacity-50 ${text.mark}`}
                    >
                      <Check size={10} /> 标记已读
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </>
  );

  if (embedded) {
    return (
      <div
        className="dm-dark-surface relative flex h-full min-h-0 w-full flex-col rounded-2xl bg-white/[0.06] text-white"
        role="dialog"
        aria-label="通知中心"
      >
        {panel}
      </div>
    );
  }

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-[60] flex justify-center md:justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="通知中心"
    >
      <button
        type="button"
        aria-label="关闭通知中心"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/35 backdrop-blur-sm"
      />
      <div className="dm-dark-surface relative flex h-full w-full max-w-sm flex-col border-white/10 bg-[#0A0C10] text-white shadow-2xl md:m-3 md:h-auto md:max-h-[min(80vh,640px)] md:rounded-2xl md:border">
        {panel}
      </div>
    </div>
  );
}
