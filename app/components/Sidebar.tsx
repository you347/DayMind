'use client';
import React, { ReactNode } from 'react';
import { BookOpen, Calendar, Flame, LayoutDashboard, Settings, Sparkles } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { ViewType } from '../types';

const NAV_ITEMS: { view: ViewType; label: string; icon: ReactNode }[] = [
  { view: 'today', label: '今日计划', icon: <Calendar size={20} /> },
  { view: 'calendar', label: '日历视图', icon: <LayoutDashboard size={20} /> },
  { view: 'insights', label: '数据分析', icon: <Sparkles size={20} /> },
  { view: 'habits', label: '习惯打卡', icon: <Flame size={20} /> },
  { view: 'journal', label: '每日日记', icon: <BookOpen size={20} /> },
  { view: 'settings', label: '系统设置', icon: <Settings size={20} /> },
];

export { NAV_ITEMS };

export default function Sidebar() {
  const activeView = useAppStore((state) => state.activeView);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const activeIndex = Math.max(
    0,
    NAV_ITEMS.findIndex((item) => item.view === activeView),
  );

  return (
    <aside className="hidden md:flex w-[260px] h-full flex-col shrink-0 z-10">
      <div className="flex h-full flex-col rounded-[32px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-sm backdrop-blur-2xl">
        <div className="mb-8 px-2 pt-1">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-7 w-7 rounded-2xl bg-[var(--accent)] shadow-sm"
              style={{ backgroundImage: 'linear-gradient(135deg, var(--accent), var(--app-glow-2))' }}
            />
            <h1 className="text-xl font-extrabold tracking-tight text-[var(--ink-strong)]">DayMind</h1>
          </div>
          <p className="mt-2 pl-9 text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--ink-muted)]">
            Aurora Planner
          </p>
        </div>

        {/*
          玻璃滑动选中块（fork 自 LeiBox glass-tab-menu 的滑动选中）。
          导航项等高 + 统一 gap，选中块偏移量由 --dm-nav-index 纯算术得出，
          无需布局测量；滑块是装饰元素，不拦截点击。
        */}
        <nav
          className="dm-nav relative flex flex-1 flex-col gap-[var(--dm-nav-gap)]"
          aria-label="主导航"
          style={{ '--dm-nav-index': activeIndex } as React.CSSProperties}
        >
          <span className="dm-nav-glass" aria-hidden="true" />
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.view;
            return (
              <button
                type="button"
                key={item.view}
                onClick={() => setActiveView(item.view)}
                aria-current={active ? 'page' : undefined}
                className={`relative z-10 flex h-[var(--dm-nav-item-h)] w-full items-center gap-3.5 rounded-[20px] px-4 text-left transition-colors duration-200 ${
                  active
                    ? 'font-bold text-[var(--accent)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-body)]'
                }`}
              >
                {item.icon}
                <span className="text-sm">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-4 rounded-2xl border border-[var(--line)] bg-[var(--surface-soft)] px-3 py-2.5 text-[11px] text-[var(--ink-muted)]">
          按 <kbd className="rounded bg-[var(--surface-strong)] px-1.5 py-0.5 font-semibold">Ctrl</kbd>
          {' + '}
          <kbd className="rounded bg-[var(--surface-strong)] px-1.5 py-0.5 font-semibold">K</kbd>
          {' '}打开命令面板
        </div>
      </div>
    </aside>
  );
}
