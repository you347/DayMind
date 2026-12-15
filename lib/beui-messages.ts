import type { LocaleMessages } from './i18n';

/**
 * beUI 组件的简体中文文案（上游只带英文）。
 * 键为组件命名空间，值为该组件内置文案的子集；没写的键自动回退到组件里的英文默认值。
 * 纯字符串对象，可以直接从服务端布局传给 LocaleProvider。
 * 新接入一个带文案的 beUI 组件时，在这里补上它的命名空间。
 */
export const beuiMessages: LocaleMessages = {
  TaskCheck: {
    /** 任务行没有文字时，勾选框的无障碍名称 */
    task: '任务',
  },
  NotificationBell: {
    notifications: '通知中心',
    unread: '通知中心，{count} 条未读',
  },
  /** 迷你趋势图（components/charts/sparkline） */
  sparkline: {
    inspect: '{label}：逐个查看数值',
    sample: '第 {index} 个',
    sampleValue: '{name}：{value}',
    range: '从 {first} 到 {last}',
    up: '上升 {percent}%',
    down: '下降 {percent}%',
  },
  /** 折线图、柱状图、迷你趋势图共用的文案 */
  xyChart: {
    noData: '暂无数据',
    missing: '无记录',
    dataCaption: '{label}数据',
    category: '类别',
    total: '合计',
    series: '系列',
    seriesValue: '{name} {value}',
    totalValue: '合计 {value}',
  },
  /** 环形图（components/charts/donut-chart） */
  donutChart: {
    label: '环形图',
    total: '合计',
  },
};
