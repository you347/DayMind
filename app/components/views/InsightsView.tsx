'use client';
import React from 'react';
import { TrendingUp, Activity, Sun, Moon, Calendar as CalendarIcon, Zap } from 'lucide-react';

export default function InsightsView() {
  const weeklyData = [45, 60, 85, 30, 50, 90, 75]; // 模拟数据
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  return (
    <div className="flex-1 p-8 space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <header className="flex justify-between items-end">
        <div>
          <h2 className="text-2xl font-extrabold text-[#1E3A8A]">数据洞察</h2>
          <p className="text-slate-500 text-sm mt-1">根据你的专注时长与情绪记录自动生成</p>
        </div>
        <div className="flex bg-white/50 backdrop-blur-md p-1 rounded-xl border border-white">
          <button className="px-4 py-1.5 text-xs font-bold bg-white shadow-sm rounded-lg text-blue-600">周</button>
          <button className="px-4 py-1.5 text-xs font-bold text-slate-400">月</button>
        </div>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* 核心卡片 1: 专注质量 */}
        <div className="md:col-span-2 bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-6 shadow-sm">
          <div className="flex justify-between items-center mb-8">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-blue-100 text-blue-600 rounded-xl"><TrendingUp size={18}/></div>
              <h3 className="font-bold text-slate-700">专注质量 (Focus Quality)</h3>
            </div>
            <span className="text-sm font-bold text-blue-600">+12% vs 上周</span>
          </div>

          {/* 简易柱状图 */}
          <div className="flex items-end justify-between h-48 gap-2 px-2">
            {weeklyData.map((val, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-3 group">
                <div
                  className="w-full bg-gradient-to-t from-blue-500 to-blue-300 rounded-t-xl transition-all duration-500 group-hover:brightness-110 relative"
                  style={{ height: `${val}%` }}
                >
                   <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-slate-800 text-white text-[10px] py-1 px-2 rounded opacity-0 group-hover:opacity-100 transition-opacity">{val}%</div>
                </div>
                <span className="text-[10px] font-bold text-slate-400 uppercase">{days[i]}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 核心卡片 2: 情绪环形统计 */}
        <div className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-6 shadow-sm flex flex-col items-center justify-center text-center">
          <h3 className="font-bold text-slate-700 mb-6 self-start">情绪分布 (Mood)</h3>
          <div className="relative w-40 h-40 mb-6">
             {/* 模拟一个环形进度条 */}
             <svg className="w-full h-full transform -rotate-90">
                <circle cx="80" cy="80" r="70" stroke="currentColor" strokeWidth="12" fill="transparent" className="text-slate-100" />
                <circle cx="80" cy="80" r="70" stroke="currentColor" strokeWidth="12" fill="transparent" strokeDasharray="440" strokeDashoffset="110" className="text-blue-500" strokeLinecap="round" />
             </svg>
             <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-black text-[#1E3A8A]">75%</span>
                <span className="text-[10px] text-slate-400 font-bold uppercase">正向能量</span>
             </div>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">本周你大部分时间处于<span className="text-blue-600 font-bold">平静与高效</span>状态</p>
        </div>
      </div>

      {/* 底部能量分布热力图 */}
      <div className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-6 shadow-sm">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-2 bg-yellow-100 text-yellow-600 rounded-xl"><Zap size={18}/></div>
            <h3 className="font-bold text-slate-700">全天能量分布 (Energy Distribution)</h3>
          </div>
          <div className="grid grid-cols-12 gap-2">
            {[...Array(24)].map((_, i) => (
              <div key={i} className="flex flex-col gap-1 italic">
                 <div className={`h-12 rounded-lg ${i > 8 && i < 18 ? 'bg-blue-400/80' : 'bg-slate-200/50'} border border-white/20 transition-all hover:scale-105`}></div>
                 <span className="text-[8px] text-slate-400 text-center">{i}h</span>
              </div>
            ))}
          </div>
      </div>
    </div>
  );
}