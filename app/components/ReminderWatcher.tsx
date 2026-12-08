'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, Clock, Timer, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { playChime, primeChime } from '../../lib/chime';
import { chunkReminderText, collectChunkReminders } from '../../lib/chunkReminders';

const STORAGE_KEY = 'daymind-notified';
const CHUNK_STORAGE_KEY = 'daymind-chunk-notified';
/** 到期后 5 分钟内仍提醒，避免长时间离线后补发一堆过期提醒 */
const DUE_WINDOW_MS = 5 * 60 * 1000;
/** 「稍后提醒」的间隔 */
const SNOOZE_MS = 5 * 60 * 1000;

interface ToastState {
  text: string;
  title: string;
  time: string;
  /** schedule = reminderAt 到点；progress = 分段追提醒 */
  kind: 'schedule' | 'progress';
}

function readKeys(storageKey: string): Set<string> {
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveKeys(storageKey: string, keys: Set<string>, limit: number): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify([...keys].slice(-limit)));
  } catch {
    // 存储失败时忽略，本轮提醒仍已展示
  }
}

export default function ReminderWatcher() {
  const tasks = useAppStore((state) => state.tasks);
  const reminderSound = useAppStore((state) => state.preferences.reminderSound);
  const [toast, setToast] = useState<ToastState | null>(null);
  const snoozeTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  // 浏览器要求先有用户手势才能播放声音；指针、键盘、触摸与回到前台都尝试解锁
  useEffect(() => {
    const unlock = () => primeChime();
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'touchstart'];
    events.forEach((event) => window.addEventListener(event, unlock, { capture: true, passive: true }));
    const onVisible = () => {
      if (document.visibilityState === 'visible') primeChime();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      events.forEach((event) =>
        window.removeEventListener(event, unlock, { capture: true } as EventListenerOptions),
      );
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const notify = useCallback(
    (payload: ToastState) => {
      setToast(payload);
      if (reminderSound) playChime(payload.kind === 'progress' ? 'nudge' : 'reminder');
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        // 移动端 Chrome 的 Notification 构造函数会直接抛错（必须走 Service Worker），
        // 包一层避免整轮提醒检查被打断
        try {
          const notification = new Notification(
            payload.kind === 'progress' ? 'DayMind 进度提醒' : 'DayMind 提醒',
            {
              body:
                payload.kind === 'progress' ? payload.text : `${payload.title}（${payload.time}）`,
            },
          );
          notification.onclick = () => {
            window.focus();
            notification.close();
          };
        } catch (error) {
          console.warn('[reminder] system notification failed', error);
        }
      }
    },
    [reminderSound],
  );

  useEffect(() => {
    const check = () => {
      const now = Date.now();
      const notified = readKeys(STORAGE_KEY);
      let changed = false;
      let scheduleFired = false;

      for (const task of tasks) {
        if (!task.reminderAt || task.completed) continue;
        const dueAt = new Date(task.reminderAt).getTime();
        if (Number.isNaN(dueAt) || dueAt > now) continue;

        const key = `${task.id}@${task.reminderAt}`;
        if (notified.has(key)) continue;

        notified.add(key);
        changed = true;

        if (now - dueAt <= DUE_WINDOW_MS) {
          scheduleFired = true;
          notify({
            kind: 'schedule',
            text: `该做「${task.title}」了（${task.time}）`,
            title: task.title,
            time: task.time,
          });
        }
      }

      if (changed) saveKeys(STORAGE_KEY, notified, 200);

      // 分段追提醒：同一轮若已经有到点提醒，先让位，避免两个 toast 互相覆盖
      if (scheduleFired) return;
      const chunkNotified = readKeys(CHUNK_STORAGE_KEY);
      const { due, consumed } = collectChunkReminders(tasks, chunkNotified, now);
      if (consumed.length > 0) {
        consumed.forEach((key) => chunkNotified.add(key));
        saveKeys(CHUNK_STORAGE_KEY, chunkNotified, 500);
      }
      if (due) {
        notify({
          kind: 'progress',
          text: chunkReminderText(due),
          title: due.task.title,
          time: due.task.time,
        });
      }
    };

    check();
    const timer = setInterval(check, 30_000);
    return () => clearInterval(timer);
  }, [tasks, notify]);

  // 卸载时清理未触发的稍后提醒
  useEffect(() => {
    const timers = snoozeTimers.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(timer);
  }, [toast]);

  const handleSnooze = () => {
    if (!toast) return;
    const payload = toast;
    setToast(null);
    const timer = setTimeout(() => notify(payload), SNOOZE_MS);
    snoozeTimers.current.push(timer);
  };

  if (!toast) return null;

  return (
    // 容器带交互按钮，不能整体做成 live region（读屏会把按钮当播报内容，且重复朗读）；
    // 只让文字部分承担 role="status"，按钮留在 live region 之外。
    <div
      role="group"
      aria-label="任务提醒"
      className="fixed bottom-6 right-6 z-50 flex items-center gap-3 bg-slate-900 text-white text-sm font-bold px-4 py-3 rounded-2xl shadow-xl animate-in slide-in-from-bottom-2 max-w-[calc(100vw-3rem)]"
    >
      {toast.kind === 'progress' ? (
        <Timer size={16} className="text-amber-300 shrink-0" />
      ) : (
        <BellRing size={16} className="text-blue-300 shrink-0" />
      )}
      <span role="status" aria-live="polite" aria-atomic="true" className="min-w-0">
        {toast.text}
      </span>
      {toast.kind === 'schedule' && (
        <button
          type="button"
          onClick={handleSnooze}
          aria-label={`5 分钟后再次提醒「${toast.title}」`}
          className="flex items-center gap-1 text-[11px] font-bold text-blue-300 hover:text-white px-2 py-1 rounded-full hover:bg-white/10 transition-colors shrink-0"
        >
          <Clock size={12} />
          5 分钟后
        </button>
      )}
      <button
        type="button"
        aria-label="关闭提醒"
        onClick={() => setToast(null)}
        className="p-1 rounded-full hover:bg-white/10 transition-colors shrink-0"
      >
        <X size={14} />
      </button>
    </div>
  );
}
