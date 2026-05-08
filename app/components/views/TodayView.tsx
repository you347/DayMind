'use client';
import React, { useState } from 'react';
// 🌟 修正引入路径，确保它指向你创建 store 的位置
import { useAppStore } from '../../store/useAppStore';
import {
  Mic, Sparkles, Coffee, Briefcase, ChevronRight, Activity, CheckCircle2
} from 'lucide-react';
import { TaskData, ChatMessage } from '../../types';

// --- 1. 行程卡片组件 ---
function ScheduleCard({
  task,
  active,
  onClick,
  onToggleComplete
}: {
  task: TaskData;
  active: boolean;
  onClick: () => void;
  onToggleComplete: (id: string) => void;
}) {
  const icons: Record<string, React.ReactNode> = {
    Briefcase: <Briefcase size={18} />,
    Sparkles: <Sparkles size={18} />,
    Coffee: <Coffee size={18} />,
  };

  const colorMap = {
    blue: 'bg-[#EFF6FF] text-[#3B82F6]',
    purple: 'bg-[#F5F3FF] text-[#8B5CF6]',
    slate: 'bg-slate-100 text-slate-500'
  };

  return (
    <div
      onClick={onClick}
      className={`flex items-center justify-between p-4 rounded-[24px] border transition-all cursor-pointer group ${
        active ? 'bg-white border-blue-200 shadow-md ring-2 ring-blue-50 relative overflow-hidden' : 'bg-white/60 border-slate-100 hover:bg-white'
      }`}
    >
      <div className="flex items-center gap-4">
        <div
          onClick={(e) => {
            e.stopPropagation();
            onToggleComplete(task.id);
          }}
          className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
            task.completed ? 'bg-green-500 text-white shadow-inner' : colorMap[task.color as keyof typeof colorMap]
          }`}
        >
          {task.completed ? <CheckCircle2 size={18} /> : (icons[task.icon] || <Activity size={18} />)}
        </div>
        <div className={task.completed ? 'opacity-40' : ''}>
          <h4 className={`text-[15px] font-bold ${task.completed ? 'line-through text-slate-400' : (active ? 'text-[#1E3A8A]' : 'text-slate-700')}`}>
            {task.title}
          </h4>
          <p className="text-xs text-slate-500">{task.desc}</p>
        </div>
      </div>
      <span className="text-sm font-semibold text-slate-400">{task.time}</span>
    </div>
  );
}

// --- 2. 主视图组件 ---
export default function TodayView({ onSelectTask, selectedTaskId }: { onSelectTask: (task: TaskData) => void, selectedTaskId?: string }) {
  const [inputValue, setInputValue] = useState('');

  // 🌟 从 Zustand 仓库中提取更新方法
  const updateStats = useAppStore(state => state.updateStats);

  const [tasks, setTasks] = useState<TaskData[]>([
      {
          id: '1',
          time: '10:00 AM',
          title: '深度专注 (低能耗)',
          desc: '处理基础文档，不消耗过多脑力。',
          icon: 'Briefcase',
          color: 'blue',
          completed: false,
          duration: "",
          location: ""
      },
      {
          id: '2',
          time: '11:30 AM',
          title: '正念休息',
          desc: '泡一杯热茶，做 5 分钟冥想。',
          icon: 'Sparkles',
          color: 'purple',
          completed: false,
          duration: "",
          location: ""
      }
  ]);

  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([
    {
      role: 'ai',
      content: '早安！我是 DayMind ✨。检测到窗外正在下雨，我为你调配了「温柔专注」模式。',
      showTasks: true
    }
  ]);

  const handleToggleTask = (id: string) => {
    setTasks(prev => prev.map(t =>
      t.id === id ? { ...t, completed: !t.completed } : t
    ));
  };

  const handleSend = async () => {
    if (!inputValue.trim()) return;

    const userMessage = inputValue;
    setInputValue('');

    const updatedHistory: ChatMessage[] = [...chatHistory, { role: 'user', content: userMessage, time: '刚刚' }];
    setChatHistory(updatedHistory);

    try {
      const apiMessages = updatedHistory.slice(-6).map(msg => ({
        role: msg.role,
        content: msg.content
      }));

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: apiMessages }),
      });

      const data = await response.json();
      if (data.error) {
        setChatHistory(prev => [...prev, { role: 'ai', content: `网络开小差了：${data.error} 🌸` }]);
        return;
      }

      let aiReply = data.reply || "";

      // 1. 解析任务 <PLAN>
      const planRegex = /<PLAN>([\s\S]*?)<\/PLAN>/;
      const planMatch = aiReply.match(planRegex);
      if (planMatch) {
        try {
          const newTaskData = JSON.parse(planMatch[1]);
          setTasks(newTaskData);
          aiReply = aiReply.replace(planRegex, '').trim();
        } catch (e) {
          console.error("PLAN 解析失败", e);
        }
      }

      // 2. 解析情绪 <META> 并更新 Zustand
      const metaRegex = /<META>([\s\S]*?)<\/META>/;
      const metaMatch = aiReply.match(metaRegex);
      if (metaMatch) {
        try {
          const metaData = JSON.parse(metaMatch[1]);
          // 🌟 核心：同步到全局
          if (metaData.energy !== undefined && metaData.mood) {
            updateStats(metaData.energy, metaData.mood);
          }
          aiReply = aiReply.replace(metaRegex, '').trim();
        } catch (e) {
          console.error("META 解析失败", e);
        }
      }

      setChatHistory(prev => [...prev, {
        role: 'ai',
        content: aiReply || '收到啦 🌸',
        showTasks: !!planMatch
      }]);

    } catch (error) {
      console.error("请求失败", error);
    }
  };

  return (
    <div className="flex flex-col h-full relative pb-24">
      <div className="flex-1 space-y-6 overflow-y-auto scrollbar-hide p-4">
        {chatHistory.map((msg, i) => (
          <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-in fade-in slide-in-from-bottom-3`}>
            <div className={`max-w-[85%] flex gap-3`}>
              {msg.role === 'ai' && (
                <div className="w-10 h-10 rounded-full bg-blue-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <Sparkles size={20}/>
                </div>
              )}
              <div className="space-y-4">
                <div className={`p-4 rounded-[22px] text-[15px] shadow-sm leading-relaxed ${
                  msg.role === 'user' 
                    ? 'bg-blue-600 text-white rounded-tr-none' 
                    : 'bg-white text-slate-700 rounded-tl-none border border-slate-50'
                }`}>
                  {msg.content}
                </div>

                {msg.showTasks && (
                  <div className="space-y-3 animate-in fade-in slide-in-from-left-4 duration-500">
                    {tasks.map(t => (
                      <ScheduleCard
                        key={t.id}
                        task={t}
                        active={selectedTaskId === t.id}
                        onClick={() => onSelectTask(t)}
                        onToggleComplete={handleToggleTask}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="absolute bottom-4 left-4 right-4 bg-white/90 backdrop-blur-xl border border-white/50 rounded-full p-1.5 flex items-center shadow-2xl ring-1 ring-black/5">
        <button className="p-3 text-slate-400 hover:text-blue-500 transition-colors"><Mic size={20} /></button>
        <input
          className="flex-1 bg-transparent px-2 outline-none text-sm text-slate-600"
          placeholder="告诉 DayMind 你的安排或心情..."
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSend()}
        />
        <button
          onClick={handleSend}
          className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-full text-xs font-bold flex items-center gap-2 transition-all active:scale-95 shadow-md"
        >
          发送 <ChevronRight size={14}/>
        </button>
      </div>
    </div>
  );
}