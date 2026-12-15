'use client';
import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Check, ClipboardCopy, Plus } from 'lucide-react';
import ChatView from './views/ChatView';
import FocusTimer from './FocusTimer';
import RightPanel from './RightPanel';
import Sidebar, { NAV_ITEMS } from './Sidebar';
import TaskEditor from './TaskEditor';
import ReminderWatcher from './ReminderWatcher';
import PushSetup from './PushSetup';
import DynamicIsland from './DynamicIsland';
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
      className="flex h-screen w-full bg-gradient-to-br from-[#F4F7FB] to-[#EAF0F8] p-3 sm:p-4 md:p-6 gap-4 md:gap-6 font-sans text-slate-800 overflow-hidden"
    >
      <Sidebar />

      <main className="flex-1 min-w-0 h-full bg-white/40 backdrop-blur-3xl border border-white/60 shadow-lg rounded-[40px] flex flex-col relative overflow-hidden z-10">
        <header className="h-16 flex items-center justify-between gap-2 sm:gap-4 px-4 md:px-8 border-b border-white/40 bg-white/10 backdrop-blur-md z-10">
          <div
            aria-live="polite"
            className="flex items-center gap-2 min-w-0 text-[#1E3A8A] font-bold"
          >
            {loadError ? (
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate text-rose-500 text-xs font-bold">{loadError}</span>
                <button
                  type="button"
                  onClick={() => void bootstrap()}
                  className="shrink-0 text-[11px] font-bold text-blue-600 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-full transition-colors"
                >
                  重试
                </button>
              </span>
            ) : (
              <div className="min-w-0">
                <span className="truncate font-extrabold sm:hidden">DayMind</span>
                <span className="hidden sm:block truncate text-sm font-extrabold text-slate-800">
                  {activeLabel}
                </span>
                <span className="hidden sm:block truncate mt-0.5 text-[10px] font-medium text-slate-400">
                  {ready ? '今天也要温柔对待自己 🌸' : '正在加载你的计划…'}
                </span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hasTodayTasks && (
              <button
                type="button"
                onClick={() => void copyTodayPlan()}
                aria-label="复制今日计划"
                title="复制今日计划"
                className="hidden sm:block p-2 rounded-xl text-slate-400 hover:text-blue-600 hover:bg-white/60 transition-colors"
              >
                {copied ? <Check size={16} className="text-green-500" /> : <ClipboardCopy size={16} />}
              </button>
            )}
            <button
              type="button"
              onClick={() => openTaskEditor()}
              className="flex items-center gap-1.5 bg-blue-600 text-white text-xs font-bold px-3 py-2 rounded-xl shadow-sm hover:bg-blue-700 hover:shadow-md active:scale-[0.97] transition-[background-color,box-shadow,transform] duration-200"
            >
              <Plus size={16} />
              <span className="hidden sm:inline">新建任务</span>
            </button>
            <nav className="flex md:hidden items-center gap-0.5" aria-label="移动端导航">
            {NAV_ITEMS.map((item) => (
              <button
                type="button"
                key={item.view}
                aria-label={item.label}
                aria-current={activeView === item.view ? 'page' : undefined}
                onClick={() => setActiveView(item.view)}
                className={`p-1.5 rounded-xl transition-colors ${
                  activeView === item.view
                    ? 'bg-white text-blue-500 shadow-sm'
                    : 'text-slate-400 hover:text-blue-500'
                }`}
              >
                {item.icon}
              </button>
            ))}
            </nav>
          </div>
        </header>

        <div className="flex-1 overflow-hidden flex flex-col">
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
            <div className="flex-1 h-full min-h-0">
              <CalendarView tasks={tasks} onToggleTask={toggleTask} />
            </div>
          )}
          {activeView === 'insights' && (
            <div className="flex-1 h-full min-h-0 overflow-y-auto scrollbar-hide">
              <InsightsView />
            </div>
          )}
          {activeView === 'habits' && (
            <div className="flex-1 h-full min-h-0 overflow-y-auto scrollbar-hide">
              <HabitsView />
            </div>
          )}
          {activeView === 'settings' && (
            <div className="flex-1 h-full min-h-0 overflow-y-auto scrollbar-hide">
              <SettingsView />
            </div>
          )}
        </div>
      </main>

      <RightPanel />
      <TaskEditor />
      <ReminderWatcher />
      <PushSetup />
      <FocusTimer />
      <DynamicIsland />
    </div>
  );
}
