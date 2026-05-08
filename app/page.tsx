'use client';
import React, { useState, useEffect, ReactNode } from 'react';
import InsightsView from './components/views/InsightsView';
import SettingsView from './components/views/SettingsView';
import CalendarView from "@/app/components/views/CalendarView";

import { ViewType, TaskData, ChatMessage } from './types';
import {
  Calendar, LayoutDashboard, Settings, User,
  Mic, Send, Sparkles, Coffee, Briefcase, X, CheckCircle2
} from 'lucide-react';

export default function DayMindAgentUI() {
  const [activeView, setActiveView] = useState<ViewType>('today');
  const [selectedTask, setSelectedTask] = useState<TaskData | null>(null);
  const [energy, setEnergy] = useState(75);
  const [disciplineDays] = useState(128);
  const [inputValue, setInputValue] = useState('');

  // 🌟 1. 任务状态懒加载初始化：合并了假数据保底和 localStorage 读取，消除 useEffect 重新渲染报错
  const [tasks, setTasks] = useState<TaskData[]>(() => {
    if (typeof window !== 'undefined') {
      const savedTasks = localStorage.getItem('daymind_tasks');
      if (savedTasks) {
        return JSON.parse(savedTasks);
      }
    }
    // 保底的默认数据
    return [
      { id: '1', time: '10:00 AM', title: '深度专注 (低能耗)', desc: '处理基础邮件。', icon: 'Briefcase', color: 'blue', duration: '90 分钟', location: 'Home Office', completed: false },
      { id: '2', time: '11:30 AM', title: '正念休息', desc: '泡一杯热茶。', icon: 'Sparkles', color: 'purple', duration: '30 min', location: 'Living Room', completed: false },
      { id: '3', time: '12:30 PM', title: '慢节奏午餐', desc: '远离屏幕。', icon: 'Coffee', color: 'slate', duration: '60 min', location: '餐厅', completed: false }
    ];
  });

  // 🌟 2. 持久化：每次 tasks 改变时，写入本地存储
  useEffect(() => {
    if (tasks.length > 0) {
      localStorage.setItem('daymind_tasks', JSON.stringify(tasks));
    }
  }, [tasks]);

  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([
    { role: 'ai', content: '早安！我是 DayMind ✨', showTasks: true }
  ]);

  const handleToggleTask = (id: string) => {
    setTasks(prev => prev.map(t => t.id === id ? { ...t, completed: !t.completed } : t));
  };

  const handleSendMessage = async () => {
    if (!inputValue.trim()) return;

    const userMsg = inputValue;
    setInputValue('');

    const newMessages = [
      ...chatHistory,
      { role: 'user', content: userMsg }
    ];

    setChatHistory(prev => [...prev,
      { role: 'user', content: userMsg, time: '刚刚' },
      { role: 'ai', content: 'DayMind 正在思考...' }
    ]);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: newMessages.map(m => ({
            role: m.role === 'ai' ? 'assistant' : m.role,
            content: m.content
          }))
        }),
      });

      const data = await res.json();
      if (data.error) throw new Error(data.error);

      let aiReply = data.reply || '未获取到有效回复 🌸';

      let newTasks: TaskData[] | null = null;
      let newEnergy: number | null = null;

      // 🌟 3. 解析 <PLAN> 标签并解决 TS 报错
      const planMatch = aiReply.match(/<PLAN>([\s\S]*?)<\/PLAN>/);
      if (planMatch) {
        try {
          const parsedTasks = JSON.parse(planMatch[1]);
          // 使用 Partial<TaskData> 替代 any，消除 ESLint 警告
          newTasks = parsedTasks.map((t: Partial<TaskData>) => ({ ...t, completed: false }) as TaskData);
          aiReply = aiReply.replace(planMatch[0], '');
        } catch (e) {
          console.error("解析任务数据失败:", e);
        }
      }

      // 🌟 4. 解析 <META> 标签
      const metaMatch = aiReply.match(/<META>([\s\S]*?)<\/META>/);
      if (metaMatch) {
        try {
          const parsedMeta = JSON.parse(metaMatch[1]);
          if (parsedMeta.energy !== undefined) {
            newEnergy = parsedMeta.energy;
          }
          aiReply = aiReply.replace(metaMatch[0], '');
        } catch (e) {
          console.error("解析元数据失败:", e);
        }
      }

      const cleanContent = aiReply.trim();

      if (newTasks) setTasks(newTasks);
      if (newEnergy !== null) setEnergy(newEnergy);

      setChatHistory(prev => {
        const newHistory = [...prev];
        newHistory[newHistory.length - 1] = {
          role: 'ai',
          content: cleanContent,
          showTasks: !!newTasks
        };
        return newHistory;
      });

    } catch (error: unknown) {
      console.error("请求失败:", error);
      const errorMessage = error instanceof Error ? error.message : '网络拥堵';

      setChatHistory(prev => {
        const newHistory = [...prev];
        newHistory[newHistory.length - 1] = {
          role: 'ai',
          content: `连接 AI 失败了: ${errorMessage}`
        };
        return newHistory;
      });
    }
  };

  return (
    <div translate="no" className="flex h-screen w-full bg-gradient-to-br from-[#F4F7FB] to-[#EAF0F8] p-6 gap-6 font-sans text-slate-800 overflow-hidden">
      {/* 侧边栏 */}
      <aside className="w-[260px] h-full flex flex-col justify-between shrink-0 z-10">
        <div className="bg-white/50 backdrop-blur-2xl border border-white/60 shadow-sm rounded-[32px] p-6 flex flex-col h-[calc(100%-100px)]">
          <div className="mb-10 pl-2">
            <h1 className="text-xl font-bold text-[#1E3A8A]">DayMind</h1>
            <p className="text-[11px] font-semibold text-slate-400 tracking-widest mt-1 uppercase">Lucid Planner</p>
          </div>
          <nav className="space-y-2 flex-1">
            <NavItem icon={<Calendar size={20} />} label="今日计划" active={activeView === 'today'} onClick={() => setActiveView('today')} />
            <NavItem icon={<LayoutDashboard size={20} />} label="日历视图" active={activeView === 'calendar'} onClick={() => setActiveView('calendar')} />
            <NavItem icon={<Sparkles size={20} />} label="数据分析" active={activeView === 'insights'} onClick={() => setActiveView('insights')} />
            <NavItem icon={<Settings size={20} />} label="系统设置" active={activeView === 'settings'} onClick={() => setActiveView('settings')} />
          </nav>
        </div>
      </aside>

      {/* 主舞台 */}
      <main className="flex-1 h-full bg-white/40 backdrop-blur-3xl border border-white/60 shadow-lg rounded-[40px] flex flex-col relative overflow-hidden z-10">
        <header className="h-16 flex items-center justify-between px-8 border-b border-white/40 bg-white/10 backdrop-blur-md z-10">
          <div className="flex items-center gap-2 text-[#1E3A8A] font-bold">今天也要温柔对待自己 🌸</div>
        </header>

        <div className="flex-1 overflow-y-auto p-10 scrollbar-hide flex flex-col gap-6 pb-32">
          {activeView === 'today' && chatHistory.map((msg, index) => (
            <div key={index} className={`flex gap-4 ${msg.role === 'user' ? 'flex-row-reverse self-end max-w-[70%]' : 'max-w-[85%]'}`}>
              <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 mt-1 shadow-md ${msg.role === 'ai' ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-500'}`}>
                {msg.role === 'ai' ? <Sparkles size={20} /> : <User size={20} />}
              </div>
              <div className="space-y-4 w-full">
                <div className={`p-5 rounded-[24px] text-[15px] shadow-sm ${msg.role === 'ai' ? 'bg-white text-slate-700' : 'bg-blue-600 text-white'}`}>{msg.content}</div>
                {msg.showTasks && (
                  <div className="space-y-3 pt-2">
                    {tasks.map(t => (
                      <ScheduleCard key={t.id} task={t} active={selectedTask?.id === t.id} onClick={() => setSelectedTask(t)} onToggle={() => handleToggleTask(t.id)} />
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* 🌟 5. 传递真实数据给日历视图 */}
          {activeView === 'calendar' && <CalendarView tasks={tasks} />}
          {activeView === 'insights' && <InsightsView />}
          {activeView === 'settings' && <SettingsView />}
        </div>

        {activeView === 'today' && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-[85%] bg-white/80 backdrop-blur-xl border border-white rounded-[32px] shadow-lg p-2 flex items-center gap-3">
            <button className="p-3 text-slate-400 hover:text-blue-500"><Mic size={22} /></button>
            <input value={inputValue} onChange={(e) => setInputValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()} placeholder="和 DayMind 聊聊..." className="flex-1 bg-transparent outline-none text-slate-700 text-[15px]" />
            <button onClick={handleSendMessage} className="bg-blue-600 text-white px-6 py-3 rounded-[24px] text-sm font-semibold flex items-center gap-2">
              <Send size={18} /> 发送
            </button>
          </div>
        )}
      </main>

      {/* 右侧面板 */}
      <aside className="relative w-[320px] h-full shrink-0 z-20 overflow-hidden">
        <div className={`absolute inset-0 transition-all duration-500 ${selectedTask ? 'translate-x-[120%] opacity-0' : 'translate-x-0'}`}>
          <WidgetCard>
            <h3 className="font-bold text-slate-700 mb-6">能量与情绪</h3>
            <span className="text-4xl font-extrabold text-blue-900">{energy}%</span>
            <input type="range" value={energy} onChange={(e) => setEnergy(parseInt(e.target.value))} className="w-full mt-4 cursor-pointer accent-blue-500" />
          </WidgetCard>
        </div>

        <div className={`absolute inset-0 bg-white/90 backdrop-blur-2xl border rounded-[32px] p-6 transition-all duration-500 ${selectedTask ? 'translate-x-0' : 'translate-x-[120%]'}`}>
          <div className="flex justify-between items-center mb-8">
            <h3 className="font-bold">任务详情</h3>
            <button onClick={() => setSelectedTask(null)} className="p-2 bg-slate-100 rounded-full"><X size={18} /></button>
          </div>
          {selectedTask && (
            <div className="space-y-6">
              <h2 className="text-2xl font-bold text-blue-900">{selectedTask.title}</h2>
              <p className="text-slate-500">{selectedTask.desc}</p>
              <button className="w-full bg-blue-600 text-white py-4 rounded-[20px] font-bold shadow-lg flex items-center justify-center gap-2">
                <CheckCircle2 size={18} /> 开始任务
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

// === 辅助组件集 (全部移出主函数体) ===
function NavItem({ icon, label, active, onClick }: { icon: ReactNode, label: string, active?: boolean, onClick: () => void }) {
  return (
    <div onClick={onClick} className={`flex items-center gap-4 px-4 py-3.5 rounded-[20px] cursor-pointer transition-all ${active ? 'bg-white shadow-sm text-blue-500 font-bold border border-white' : 'text-slate-500 hover:bg-white/40'}`}>
      {icon} <span className="text-sm">{label}</span>
    </div>
  );
}

function ScheduleCard({ task, active, onClick, onToggle }: { task: TaskData, active?: boolean, onClick: () => void, onToggle: () => void }) {
  const colorMap = { blue: 'bg-[#EFF6FF] text-[#3B82F6]', purple: 'bg-[#F5F3FF] text-[#8B5CF6]', slate: 'bg-slate-100 text-slate-500' };
  return (
    <div onClick={onClick} className={`flex items-center justify-between p-4 rounded-[24px] border transition-all cursor-pointer ${active ? 'bg-white border-blue-200 shadow-md ring-2 ring-blue-50' : 'bg-white/60 border-slate-100'}`}>
      <div className="flex items-center gap-4">
        <div onClick={(e) => { e.stopPropagation(); onToggle(); }} className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${task.completed ? 'bg-green-500 text-white shadow-inner' : colorMap[task.color as keyof typeof colorMap]}`}>
          {task.completed ? <CheckCircle2 size={18} /> : (task.icon === 'Briefcase' ? <Briefcase size={18} /> : <Sparkles size={18} />)}
        </div>
        <div className={task.completed ? 'opacity-40' : ''}>
          <h4 className={`text-[15px] font-bold ${task.completed ? 'line-through text-slate-400' : 'text-slate-700'}`}>{task.title}</h4>
          <p className="text-xs text-slate-500">{task.desc}</p>
        </div>
      </div>
      <span className="text-sm font-semibold text-slate-400">{task.time}</span>
    </div>
  );
}

function WidgetCard({ children }: { children: ReactNode }) {
  return <div className="bg-white/50 backdrop-blur-xl border border-white/60 shadow-sm rounded-[32px] p-6 mb-6">{children}</div>;
}