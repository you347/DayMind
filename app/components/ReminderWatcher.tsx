'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, Clock, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { playChime, primeChime } from '../../lib/chime';

const STORAGE_KEY = 'daymind-notified';
/** 到期后 5 分钟内仍提醒，避免长时间离线后补发一堆过期提醒 */
const DUE_WINDOW_MS = 5 * 60 * 1000;
/** 「稍后提醒」的间隔 */
const SNOOZE_MS = 5 * 60 * 1000;

interface ToastState {
  text: string;
  title: string;
  time: string;
}

function readNotified(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : []);
  } catch {
    return new Set();
  }
}

export default function ReminderWatcher() {
  const tasks = useAppStore((state) => state.tasks);
  const reminderSound = useAppStore((state) => state.preferences.reminderSound);
  const [toast, setToast] = useState<ToastState | null>(null);
  const snoozeTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  // 浏览器要求先有用户手势才能播放声音，首次交互时解锁音频
  useEffect(() => {
    const unlock = () => primeChime();
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  const notify = useCallback(
    (payload: ToastState) => {
      setToast(payload);
      if (reminderSound) playChime();
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const notification = new Notification('DayMind 提醒', {
          body: `${payload.title}（${payload.time}）`,
        });
        notification.onclick = () => {
          window.focus();
          notification.close();
        };
      }
    },
    [reminderSound],
  );

  useEffect(() => {
    const check = () => {
      const now = Date.now();
      const notified = readNotified();
      let changed = false;

      for (const task of tasks) {
        if (!task.reminderAt || task.completed) continue;
        const dueAt = new Date(task.reminderAt).getTime();
        if (Number.isNaN(dueAt) || dueAt > now) continue;

        const key = `${task.id}@${task.reminderAt}`;
        if (notified.has(key)) continue;

        notified.add(key);
        changed = true;

        if (now - dueAt <= DUE_WINDOW_MS) {
          notify({
            text: `该做「${task.title}」了（${task.time}）`,
            title: task.title,
            time: task.time,
          });
        }
      }

      if (changed) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify([...notified].slice(-200)));
        } catch {
          // 忽略存储失败，提醒仍已展示
        }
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
    <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 bg-slate-900 text-white text-sm font-bold px-4 py-3 rounded-2xl shadow-xl animate-in slide-in-from-bottom-2">
      <BellRing size={16} className="text-blue-300 shrink-0" />
      <span>{toast.text}</span>
      <button
        type="button"
        onClick={handleSnooze}
        className="flex items-center gap-1 text-[11px] font-bold text-blue-200 hover:text-white px-2 py-1 rounded-full hover:bg-white/10 transition-colors shrink-0"
      >
        <Clock size={12} />
        5 分钟后
      </button>
      <button
        type="button"
        aria-label="关闭提醒"
        onClick={() => setToast(null)}
        className="p-1 rounded-full hover:bg-white/10 transition-colors"
      >
        <X size={14} />
      </button>
    </div>
  );
}
