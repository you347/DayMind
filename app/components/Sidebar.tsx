'use client';
import React, { ReactNode } from 'react';
import { Calendar, Flame, LayoutDashboard, Settings, Sparkles } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { ViewType } from '../types';

const NAV_ITEMS: { view: ViewType; label: string; icon: ReactNode }[] = [
  { view: 'today', label: '今日计划', icon: <Calendar size={20} /> },
  { view: 'calendar', label: '日历视图', icon: <LayoutDashboard size={20} /> },
  { view: 'insights', label: '数据分析', icon: <Sparkles size={20} /> },
  { view: 'habits', label: '习惯打卡', icon: <Flame size={20} /> },
  { view: 'settings', label: '系统设置', icon: <Settings size={20} /> },
];

export { NAV_ITEMS };

export default function Sidebar() {
  const activeView = useAppStore((state) => state.activeView);
  const setActiveView = useAppStore((state) => state.setActiveView);

  return (
    <aside className="hidden md:flex w-[260px] h-full flex-col justify-between shrink-0 z-10">
      <div className="bg-white/50 backdrop-blur-2xl border border-white/60 shadow-sm rounded-[32px] p-6 flex flex-col h-[calc(100%-100px)]">
        <div className="mb-10 pl-2">
          <h1 className="text-xl font-bold text-[#1E3A8A]">DayMind</h1>
          <p className="text-[11px] font-semibold text-slate-400 tracking-widest mt-1 uppercase">
            Lucid Planner
          </p>
        </div>
        <nav className="space-y-2 flex-1">
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.view;
            return (
              <button
                type="button"
                key={item.view}
                onClick={() => setActiveView(item.view)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-4 px-4 py-3.5 rounded-[20px] text-left transition-all ${
                  active
                    ? 'bg-white shadow-sm text-blue-500 font-bold border border-white'
                    : 'text-slate-500 hover:bg-white/40'
                }`}
              >
                {item.icon}
                <span className="text-sm">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}
