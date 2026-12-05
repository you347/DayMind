import type { RepeatRule } from './repeat';

/** 模板里的一条任务，apply 时按 repeatRule 展开成具体日期 */
export interface TemplateTask {
  title: string;
  time: string;
  estimatedMinutes?: number;
  priority?: 'low' | 'medium' | 'high';
  desc?: string;
  fixed?: boolean;
  repeatRule?: RepeatRule;
}

/** 模板里的一个习惯，icon 使用客户端 Habit 图标枚举里的名称 */
export interface TemplateHabit {
  name: string;
  icon: string;
  color: string;
}

export interface TaskTemplate {
  id: string;
  name: string;
  desc: string;
  tasks: TemplateTask[];
  habits: TemplateHabit[];
}

/**
 * 三套一键铺开的场景模板。
 *
 * 时间约束：同一天内的任务互不重叠，estimatedMinutes 与时间间隔自洽。
 * 重复规则：daily/weekdays 会按 30 天展开、apply 时最多取前 14 天；
 * weekly 表示与起始日相同的星期几，作为「每周一次」的近似表达。
 */
export const TEMPLATES: TaskTemplate[] = [
  {
    id: 'exam-week',
    name: '考试周冲刺',
    desc: '连续 7 天的主科复习、刷题与错题回顾，配上早睡和喝水，把冲刺节奏稳住。',
    tasks: [
      {
        title: '晨间背诵',
        time: '07:30',
        estimatedMinutes: 40,
        priority: 'medium',
        desc: '背记公式、单词或需要强记忆的考点，趁头脑清醒先过一遍。',
        repeatRule: 'daily',
      },
      {
        title: '主科复习',
        time: '09:00',
        estimatedMinutes: 90,
        priority: 'high',
        desc: '整块时间攻主科：先梳理知识框架，再啃一处薄弱章节。',
        repeatRule: 'daily',
      },
      {
        title: '刷题',
        time: '14:00',
        estimatedMinutes: 60,
        priority: 'medium',
        desc: '限时完成一组真题或专项题，模拟考场节奏。',
        repeatRule: 'daily',
      },
      {
        title: '错题回顾',
        time: '20:00',
        estimatedMinutes: 45,
        priority: 'medium',
        desc: '把当天错题归类，写下错因和正确思路，第二天早上先看一遍。',
        repeatRule: 'daily',
      },
    ],
    habits: [
      { name: '早睡', icon: 'Moon', color: 'green' },
      { name: '喝水', icon: 'Droplets', color: 'blue' },
    ],
  },
  {
    id: 'fitness-start',
    name: '健身入门',
    desc: '每周一次力量训练、工作日拉伸和训练前热身，从低门槛开始建立运动习惯。',
    tasks: [
      {
        title: '户外快走',
        time: '10:00',
        estimatedMinutes: 45,
        priority: 'low',
        desc: '每周挑一天出门快走 45 分钟，心率微微上升即可，不用追求配速。',
        repeatRule: 'weekly',
      },
      {
        title: '训练前热身',
        time: '18:30',
        estimatedMinutes: 15,
        priority: 'low',
        desc: '动态拉伸肩、髋、膝和踝，把关节活动开再上重量。',
        repeatRule: 'weekly',
      },
      {
        title: '力量训练',
        time: '19:00',
        estimatedMinutes: 60,
        priority: 'medium',
        desc: '建议放在周一/三/五：深蹲、推、拉各选一个动作，组间休息 90 秒。',
        repeatRule: 'weekly',
      },
      {
        title: '拉伸放松',
        time: '20:15',
        estimatedMinutes: 20,
        priority: 'low',
        desc: '工作日晚上做 20 分钟静态拉伸，重点放松当天紧张的大肌群。',
        repeatRule: 'weekdays',
      },
    ],
    habits: [
      { name: '训练打卡', icon: 'Dumbbell', color: 'rose' },
      { name: '每天 8000 步', icon: 'Bike', color: 'blue' },
    ],
  },
  {
    id: 'intern-routine',
    name: '实习作息',
    desc: '工作日从通勤到复盘的完整节奏，把深度工作和准点下班都安排进日历。',
    tasks: [
      {
        title: '通勤',
        time: '07:30',
        estimatedMinutes: 40,
        priority: 'low',
        desc: '路上可以听行业播客或过一遍今天的待办，别把工作带进地铁。',
        repeatRule: 'weekdays',
      },
      {
        title: '深度工作',
        time: '09:30',
        estimatedMinutes: 90,
        priority: 'high',
        desc: '关掉消息提醒，只处理当天最重要的一件事，先产出草稿再打磨。',
        repeatRule: 'weekdays',
      },
      {
        title: '午休',
        time: '12:00',
        estimatedMinutes: 30,
        priority: 'low',
        desc: '离开工位吃饭并闭眼休息，下午的效率靠这半小时。',
        repeatRule: 'weekdays',
      },
      {
        title: '复盘',
        time: '18:30',
        estimatedMinutes: 20,
        priority: 'medium',
        desc: '记录今天完成了什么、卡在哪里，给明天留一条明确的下一步。',
        repeatRule: 'weekdays',
      },
    ],
    habits: [
      { name: '准点下班', icon: 'Moon', color: 'purple' },
      { name: '每日复盘', icon: 'PenLine', color: 'green' },
    ],
  },
];
