'use client';
import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Check, ClipboardCopy, Plus, Settings } from 'lucide-react';
import ChatView from './views/ChatView';
import FocusTimer from './FocusTimer';
import MobileTabBar from './MobileTabBar';
import RightPanel from './RightPanel';
import Sidebar, { NAV_ITEMS } from './Sidebar';
import TaskEditor from './TaskEditor';
import ReminderWatcher from './ReminderWatcher';
import PushSetup from './PushSetup';
import CommandPalette from './CommandPalette';
import ViewSkeleton from './ViewSkeleton';
import { useAppStore } from '../store/useAppStore';
import { todayKey } from '../../lib/date';

/**
 * 非首屏视图按需加载：首个交互前不下载/解析这四份代码。
 * 统一用固定高度的骨架占位，避免切页时布局跳动。
 */
const loadingView = () => <ViewSkeleton />;

const CalendarView = dynamic(() => import('./views/CalendarView'), {
  ssr: false,
  loading: loadingView,
});
const InsightsView = dynamic(() => import('./views/InsightsView'), {
  ssr: false,
  loading: loadingView,
});
const HabitsView = dynamic(() => import('./views/HabitsView'), {
  ssr: false,
  loading: loadingView,
});
const JournalView = dynamic(() => import('./views/JournalView'), {
  ssr: false,
  loading: loadingView,
});
const SettingsView = dynamic(() => import('./views/SettingsView'), {
  ssr: false,
  loading: loadingView,
});

/**
 * 应用外壳（登录后的主界面）。
 * 登录校验在 app/page.tsx 的服务端完成，这里只负责界面与客户端状态。
 */
export default function AppShell() {
  const activeView = useAppStore((state) => state.activeView);
  const tasks = useAppStore((state) => state.tasks);
  const toggleTask = useAppStore((state) => state.toggleTask);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const openTaskEditor = useAppStore((state) => state.openTaskEditor);
  const bootstrap = useAppStore((state) => state.bootstrap);
  const ready = useAppStore((state) => state.ready);
  const loadError = useAppStore((state) => state.loadError);
  const [copied, setCopied] = useState(false);

  // 挂载后从服务端加载当前账号的数据
  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // 快捷键：N 新建任务，/ 跳到今日视图并聚焦聊天输入
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (typing || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === 'n' || event.key === 'N') {
        if (useAppStore.getState().editor.open) return;
        event.preventDefault();
        openTaskEditor();
      } else if (event.key === '/') {
        event.preventDefault();
        setActiveView('today');
        window.setTimeout(() => window.dispatchEvent(new Event('daymind:focus-chat')), 60);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openTaskEditor, setActiveView]);

  const copyTodayPlan = async () => {
    const todayTasks = tasks.filter((task) => task.date === todayKey());
    if (todayTasks.length === 0) return;
    const now = new Date();
    const lines = todayTasks.map((task) => {
      const mark = task.completed ? '[x]' : '[ ]';
      const extra = task.desc ? `（${task.desc}）` : '';
      return `${mark} ${task.time} ${task.title}${extra}`;
    });
    const text = `🌸 DayMind 今日计划（${now.getMonth() + 1}月${now.getDate()}日）\n${lines.join('\n')}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      window.alert('复制失败，请手动选择文本复制');
    }
  };

  const hasTodayTasks = tasks.some((task) => task.date === todayKey());
  const activeLabel = NAV_ITEMS.find((item) => item.view === activeView)?.label ?? 'DayMind';

  return (
    <div
      translate="no"
      className="relative flex h-dvh w-full flex-col gap-0 overflow-clip bg-[var(--app-bg)] p-0 font-sans text-[var(--ink-body)] md:h-screen md:flex-row md:gap-6 md:p-6"
    >
      {/* 晨光光斑：随主题切换，仅作背景装饰 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-40 -top-48 h-[560px] w-[560px] rounded-full opacity-70 blur-3xl"
        style={{ background: 'radial-gradient(circle, var(--app-glow-1) 0%, transparent 68%)' }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-52 -right-40 h-[620px] w-[620px] rounded-full opacity-60 blur-3xl"
        style={{ background: 'radial-gradient(circle, var(--app-glow-2) 0%, transparent 70%)' }}
      />

      <Sidebar />

      <main className="relative z-10 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--surface)] md:h-full md:rounded-[40px] md:border md:border-[var(--line)] md:shadow-lg md:backdrop-blur-3xl">
        <header className="z-10 flex min-h-14 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--surface-soft)] px-3 pt-[var(--dm-safe-top)] backdrop-blur-md md:h-16 md:min-h-0 md:gap-4 md:px-8 md:pt-0">
          <div
            aria-live="polite"
            className="flex min-w-0 items-center gap-2 font-bold text-[var(--ink-strong)]"
          >
            {loadError ? (
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate text-xs font-bold text-rose-500">{loadError}</span>
                <button
                  type="button"
                  onClick={() => void bootstrap()}
                  className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--accent)] transition-colors hover:opacity-80"
                >
                  重试
                </button>
              </span>
            ) : (
              <div className="min-w-0">
                <span className="block truncate text-base font-extrabold leading-tight text-[var(--ink-strong)] md:text-sm">
                  {activeLabel}
                </span>
                <span className="mt-0.5 hidden truncate text-[10px] font-medium text-[var(--ink-muted)] md:block">
                  {ready ? '今天也要温柔对待自己 🌸' : '正在加载你的计划…'}
                </span>
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {hasTodayTasks && (
              <button
                type="button"
                onClick={() => void copyTodayPlan()}
                aria-label="复制今日计划"
                title="复制今日计划"
                className="hidden rounded-xl p-2 text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--accent)] sm:block"
              >
                {copied ? <Check size={16} className="text-green-500" /> : <ClipboardCopy size={16} />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveView('settings')}
              aria-label="系统设置"
              title="系统设置"
              aria-current={activeView === 'settings' ? 'page' : undefined}
              className={`flex min-h-11 min-w-11 items-center justify-center rounded-xl transition-colors md:hidden ${
                activeView === 'settings'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--accent)]'
              }`}
            >
              <Settings size={20} />
            </button>
            <button
              type="button"
              onClick={() => openTaskEditor()}
              aria-label="新建任务"
              className="flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-bold text-[var(--on-accent)] shadow-sm transition-[box-shadow,transform,opacity] duration-200 hover:opacity-90 hover:shadow-md active:scale-[0.97] md:min-h-0"
            >
              <Plus size={16} />
              <span className="hidden sm:inline">新建任务</span>
            </button>
          </div>
        </header>

        <div className="flex flex-1 flex-col overflow-hidden pb-[var(--dm-tabbar-total)] md:pb-0">
          <div
            className={
              activeView === 'today'
                ? 'flex h-full min-h-0 flex-1 flex-col animate-in fade-in duration-200'
                : 'hidden'
            }
          >
            <ChatView />
          </div>
          {activeView === 'calendar' && (
            <div className="h-full min-h-0 flex-1">
              <CalendarView tasks={tasks} onToggleTask={toggleTask} />
            </div>
          )}
          {activeView === 'insights' && (
            <div className="h-full min-h-0 flex-1 overflow-y-auto scrollbar-hide">
              <InsightsView />
            </div>
          )}
          {activeView === 'habits' && (
            <div className="h-full min-h-0 flex-1 overflow-y-auto scrollbar-hide">
              <HabitsView />
            </div>
          )}
          {activeView === 'journal' && (
            <div className="h-full min-h-0 flex-1">
              <JournalView />
            </div>
          )}
          {activeView === 'settings' && (
            <div className="h-full min-h-0 flex-1 overflow-y-auto scrollbar-hide">
              <SettingsView />
            </div>
          )}
        </div>
      </main>

      <MobileTabBar />
      <RightPanel />
      <TaskEditor />
      <ReminderWatcher />
      <PushSetup />
      <FocusTimer />
      <CommandPalette />
    </div>
  );
}
