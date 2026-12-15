'use client';
import React from 'react';
import { BookOpen, Calendar, Flame, LayoutDashboard, Sparkles } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { ViewType } from '../types';

const TABS: { view: ViewType; label: string; Icon: typeof Calendar }[] = [
  { view: 'today', label: '今日', Icon: Calendar },
  { view: 'calendar', label: '日历', Icon: LayoutDashboard },
  { view: 'journal', label: '日记', Icon: BookOpen },
  { view: 'habits', label: '习惯', Icon: Flame },
  { view: 'insights', label: '洞察', Icon: Sparkles },
];

/** 移动端（<768px）底部五槽位导航；settings 走顶部栏，故此处无激活项。 */
export default function MobileTabBar(): React.JSX.Element {
  const activeView = useAppStore((state) => state.activeView);
  const setActiveView = useAppStore((state) => state.setActiveView);

  return (
    <nav className="dm-tabbar md:hidden" aria-label="移动端主导航">
      <div className="flex items-stretch" style={{ height: 'var(--dm-tabbar-h)' }}>
        {TABS.map(({ view, label, Icon }) => {
          const active = activeView === view;
          return (
            <button
              type="button"
              key={view}
              onClick={() => setActiveView(view)}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold transition-colors ${
                active ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
              }`}
            >
              <Icon size={22} aria-hidden="true" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}