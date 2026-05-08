import React, { useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight, Plus, Info, CheckCircle2, Clock } from 'lucide-react';
import { TaskData } from '../../types'; // 🌟 引入全局的 TaskData 类型

// 🌟 1. 定义组件参数，接收主页面传来的真实任务
interface CalendarViewProps {
  tasks?: TaskData[];
}

export default function CalendarView({ tasks = [] }: CalendarViewProps) {
  // 🌟 2. 获取真实的当前时间
  const [today, setToday] = useState(new Date());

  const currentYear = today.getFullYear();
  const currentMonthName = today.toLocaleString('en-US', { month: 'long' });
  const currentDay = today.getDate();
  const currentDayName = today.toLocaleString('en-US', { weekday: 'short' });

  // 计算当月有多少天
  const daysInMonth = new Date(currentYear, today.getMonth() + 1, 0).getDate();

  const days = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

  // 🌟 3. 动态生成日历数据，并将真实任务挂载到“今天”
  const calendarDays = Array.from({ length: daysInMonth }, (_, i) => {
    const day = i + 1;
    // 只有“今天”才会显示我们传入的任务
    const dayTasks = day === currentDay ? tasks : [];
    return { day, events: dayTasks };
  });

  return (
    <div className="flex h-full animate-in fade-in slide-in-from-right-4 duration-700">
      {/* 左侧：日历主体 */}
      <div className="flex-1 p-8 overflow-y-auto scrollbar-hide">
        <header className="flex justify-between items-center mb-10">
          <div>
            {/* 显示真实年月 */}
            <h2 className="text-3xl font-extrabold text-slate-800">{currentMonthName} {currentYear}</h2>
            <p className="text-slate-500 text-sm mt-1 font-medium">Focus on deep work and strategic planning.</p>
          </div>
          <div className="flex bg-slate-100/80 backdrop-blur-md p-1 rounded-xl border border-white">
            <button className="px-4 py-1.5 text-xs font-bold text-slate-400">Week</button>
            <button className="px-4 py-1.5 text-xs font-bold bg-white shadow-sm rounded-lg text-blue-600">Month</button>
          </div>
        </header>

        {/* 日历网格 */}
        <div className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[40px] p-8 shadow-sm">
          <div className="grid grid-cols-7 gap-4 mb-4">
            {days.map(d => (
              <div key={d} className="text-center text-[10px] font-black text-slate-400 tracking-widest">{d}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 auto-rows-[120px] gap-2">
            {calendarDays.map((dayData, i) => {
              const isToday = dayData.day === currentDay;
              return (
                <div
                  key={i}
                  className={`relative p-3 rounded-[24px] border border-transparent hover:border-blue-200 transition-all cursor-pointer group overflow-hidden ${isToday ? 'bg-white shadow-md ring-1 ring-blue-500/10' : ''}`}
                >
                  <span className={`text-sm font-bold ${isToday ? 'text-blue-600' : 'text-slate-400'}`}>
                    {dayData.day}
                  </span>

                  {/* 🌟 4. 将真实的 AI 任务渲染成日历气泡 */}
                  <div className="mt-2 space-y-1">
                    {dayData.events.slice(0, 3).map((task) => ( // 最多显示3个防止溢出
                      <div key={task.id} className={`text-[9px] font-bold p-1 px-2 rounded-lg truncate transition-opacity ${
                        task.completed ? 'bg-green-50 text-green-500 opacity-60' : 'bg-blue-50 text-blue-500'
                      }`}>
                        {task.title}
                      </div>
                    ))}
                    {dayData.events.length > 3 && (
                      <div className="text-[9px] font-bold text-slate-400 pl-1">+{dayData.events.length - 3} more</div>
                    )}
                  </div>

                  {/* 选中态的蓝条 */}
                  {isToday && <div className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-1 bg-blue-500 rounded-b-full"></div>}
                </div>
              );
            })}
          </div>
        </div>

        {/* 底部按钮 */}
        <button className="mt-8 bg-blue-500 hover:bg-blue-600 text-white font-bold py-3 px-8 rounded-2xl flex items-center gap-2 transition-all shadow-lg shadow-blue-200">
          <Plus size={18} />
          <span>New Event</span>
        </button>
      </div>

      {/* 右侧：详情面板 */}
      <aside className="w-[320px] bg-slate-50/50 backdrop-blur-xl border-l border-white/50 p-6 flex flex-col gap-6 overflow-y-auto scrollbar-hide">
        <div>
          {/* 显示真实日期和动态任务数量 */}
          <h3 className="text-xl font-black text-slate-800">{currentDayName}, {currentMonthName.substring(0,3)} {currentDay}</h3>
          <p className="text-xs text-slate-400 font-bold uppercase mt-1">{tasks.length} events today</p>
        </div>

        {/* AI 建议卡片 */}
        <div className="bg-white p-5 rounded-3xl border border-blue-50 shadow-sm relative overflow-hidden group">
          <div className="flex gap-3 relative z-10">
            <div className="shrink-0 w-8 h-8 bg-blue-500 rounded-full flex items-center justify-center text-white">
              <Info size={16} />
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed italic">
              {tasks.length > 0
                ? "Your AI plan is ready. Focus on one task at a time and remember to take breaks."
                : "No tasks for today yet. Try chatting with DayMind to generate a smart schedule."}
            </p>
          </div>
          <div className="absolute top-0 right-0 w-24 h-24 bg-blue-50 rounded-full -mr-10 -mt-10 group-hover:scale-110 transition-transform"></div>
        </div>

        {/* 🌟 5. 真实的日程列表时间轴 */}
        <div className="space-y-0">
          {tasks.length > 0 ? tasks.map((task, index) => (
            <div key={task.id} className="flex gap-4">
              <div className="flex flex-col items-center">
                <div className={`w-2 h-2 rounded-full ${task.completed ? 'bg-green-500' : 'bg-blue-500'}`}></div>
                {/* 最后一项不需要连接线 */}
                {index !== tasks.length - 1 && <div className="w-[2px] h-full bg-slate-100 min-h-[40px]"></div>}
              </div>
              <div className="pb-4 w-full">
                 <p className={`text-[10px] font-black uppercase tracking-tighter ${task.completed ? 'text-green-500' : 'text-blue-500'}`}>
                   {task.time} {task.duration && `(${task.duration})`}
                 </p>
                 <div className={`mt-2 p-4 bg-white rounded-2xl border shadow-sm transition-all ${task.completed ? 'border-green-100 opacity-60' : 'border-slate-100'}`}>
                   <p className={`text-sm font-bold ${task.completed ? 'text-slate-400 line-through' : 'text-slate-700'}`}>{task.title}</p>
                   <p className="text-[10px] text-slate-400 mt-1">{task.desc}</p>
                 </div>
              </div>
            </div>
          )) : (
            <div className="text-center py-8 text-slate-400 text-sm">No schedule for today.</div>
          )}
        </div>

        {/* 🌟 6. 真实的今日待办 (To-Do Today) */}
        <div className="mt-auto bg-white/40 rounded-[32px] p-6 border border-white">
          <div className="flex justify-between items-center mb-4">
            <h4 className="font-bold text-slate-700 text-sm">To-Do Today</h4>
            <Plus size={14} className="text-blue-500 cursor-pointer" />
          </div>
          <ul className="space-y-3">
             {tasks.length > 0 ? tasks.map(task => (
               <TodoItem key={task.id} label={task.title} checked={task.completed} />
             )) : (
               <li className="text-xs text-slate-400">Empty list</li>
             )}
          </ul>
        </div>
      </aside>
    </div>
  );
}

// 辅助组件保持不变
function TodoItem({ label, checked }: { label: string, checked: boolean }) {
  return (
    <li className="flex items-center gap-3 group cursor-pointer">
      <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all shrink-0 ${
        checked ? 'bg-blue-500 border-blue-500 text-white' : 'border-slate-200 group-hover:border-blue-300'
      }`}>
        {checked && <CheckCircle2 size={12} />}
      </div>
      <span className={`text-xs font-medium truncate ${checked ? 'text-slate-400 line-through' : 'text-slate-600'}`}>{label}</span>
    </li>
  );
}