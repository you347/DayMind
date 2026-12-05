import type { MetadataRoute } from 'next';

/** PWA 清单：让 DayMind 可以安装到桌面 / 手机主屏幕 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'DayMind · 温柔日程助手',
    short_name: 'DayMind',
    description: 'AI 驱动的个人日程与习惯助手：规划任务、番茄专注、习惯打卡与数据洞察。',
    start_url: '/',
    display: 'standalone',
    background_color: '#eef2fb',
    theme_color: '#4f46e5',
    lang: 'zh-CN',
    icons: [
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
