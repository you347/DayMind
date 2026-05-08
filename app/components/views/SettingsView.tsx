'use client';
import React, { useState } from 'react';
import { User, Bell, Shield, Sliders, Moon, MessageSquare, ChevronRight } from 'lucide-react';

export default function SettingsView() {
  const [tone, setTone] = useState(30); // 0 为 Empathic, 100 为 Analytical

  return (
    <div className="flex-1 p-8 max-w-4xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <header>
        <h2 className="text-2xl font-extrabold text-[#1E3A8A]">系统设置</h2>
        <p className="text-slate-500 text-sm mt-1">管理你的偏好与 AI 交互风格</p>
      </header>

      {/* 个人资料区 */}
      <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-6 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-blue-500 to-indigo-500 flex items-center justify-center text-white text-xl font-bold border-4 border-white shadow-md">
            AC
          </div>
          <div>
            <h4 className="font-bold text-slate-800">Alex Chen</h4>
            <p className="text-sm text-slate-500">alex.chen@daymind.ai</p>
          </div>
        </div>
        <button className="px-4 py-2 text-xs font-bold border border-slate-200 rounded-xl hover:bg-white transition-colors">编辑资料</button>
      </section>

      {/* AI 调校区 */}
      <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-8 space-y-8">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-purple-100 text-purple-600 rounded-xl"><Sliders size={18}/></div>
          <h3 className="font-bold text-slate-700">AI 行为模式</h3>
        </div>

        <div className="space-y-6">
          <div>
            <div className="flex justify-between mb-4">
              <label className="text-sm font-bold text-slate-600 uppercase tracking-wider">沟通语调 (Communication Tone)</label>
              <span className="text-sm font-bold text-blue-600">{tone < 50 ? '温柔共情' : '理智分析'}</span>
            </div>
            <div className="relative pt-1">
              <div className="flex justify-between text-[10px] font-bold text-slate-400 mb-2 uppercase">
                <span>Empathetic (共情)</span>
                <span>Analytical (理智)</span>
              </div>
              <input
                type="range"
                value={tone}
                onChange={(e) => setTone(parseInt(e.target.value))}
                className="w-full h-2 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-blue-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-between p-4 bg-white/40 rounded-2xl border border-white">
             <div className="flex items-center gap-3">
                <MessageSquare size={18} className="text-slate-400" />
                <div>
                   <p className="text-sm font-bold text-slate-700">详细模式</p>
                   <p className="text-xs text-slate-500">让 AI 提供更长、更深入的计划建议</p>
                </div>
             </div>
             <div className="w-12 h-6 bg-blue-500 rounded-full relative p-1 cursor-pointer">
                <div className="absolute right-1 top-1 w-4 h-4 bg-white rounded-full shadow-sm"></div>
             </div>
          </div>
        </div>
      </section>

      {/* 其他选项 */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
         <SettingItem icon={<Bell size={18}/>} label="通知提醒" value="已开启" />
         <SettingItem icon={<Shield size={18}/>} label="数据隐私" value="最高级" />
         <SettingItem icon={<Moon size={18}/>} label="深色模式" value="自动" />
         <SettingItem icon={<User size={18}/>} label="同步设置" value="iCloud" />
      </section>
    </div>
  );
}

function SettingItem({ icon, label, value }: { icon: React.ReactNode, label: string, value: string }) {
  return (
    <div className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-2xl p-4 flex items-center justify-between hover:bg-white transition-all cursor-pointer group">
      <div className="flex items-center gap-3">
        <div className="text-slate-400 group-hover:text-blue-500 transition-colors">{icon}</div>
        <span className="text-sm font-bold text-slate-700">{label}</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs text-slate-400 font-medium">{value}</span>
        <ChevronRight size={14} className="text-slate-300" />
      </div>
    </div>
  );
}