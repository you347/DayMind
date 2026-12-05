import type { Metadata } from 'next';
import DynamicIsland from '../components/DynamicIsland';

export const metadata: Metadata = {
  title: 'DayMind 灵动岛',
};

/**
 * 桌面壳专用页面：透明背景、无滚动，只渲染岛体。
 * 由 Electron 悬浮窗加载（也可在浏览器里访问用于调试）。
 */
export default function IslandPage() {
  return (
    <>
      <style>{`html,body{background:transparent!important;overflow:hidden;margin:0;}`}</style>
      <DynamicIsland desktop />
    </>
  );
}