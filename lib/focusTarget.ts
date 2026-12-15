import type { TaskData } from '../app/types';

/**
 * 挑出适合立刻开始专注的任务：今天及以后、尚未完成的任务里，日期与时间最靠前的一条。
 * 已过期的任务不在这里推荐，避免一上来就把人带回昨天的待办。
 */
export function pickFocusTarget(tasks: TaskData[], today: string): TaskData | null {
  let target: TaskData | null = null;
  for (const task of tasks) {
    if (task.completed || task.date < today) continue;
    // 日期与时间都是定长字符串，拼接后按字典序比较即为先后顺序
    if (!target || `${task.date} ${task.time}` < `${target.date} ${target.time}`) {
      target = task;
    }
  }
  return target;
}
