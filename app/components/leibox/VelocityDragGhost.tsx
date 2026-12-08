'use client';
import { useEffect, useRef } from 'react';

/**
 * 拖拽惯性 ghost（fork 自 LeiBox `velocity-drag` 的拖拽物理）。
 * 设计/实现来源：LeiBox 组件包（velocity-drag）。
 *
 * 与原引擎的差异：
 * - 原引擎是一整套仿 macOS 日历窗口 + 自绘鼠标拖拽（mousedown/mousemove）；
 *   这里只 fork 它真正有价值的部分——拖拽影像的物理反馈，并保留原生 HTML5 拖放语义
 *   （dataTransfer、键盘与触屏回退都不受影响）；
 * - 去掉了窗口装饰、硬编码的假日程与内嵌样式，改成可复用的 ghost 图层；
 * - 物理参数与原引擎一致：位置以 0.45 阻尼跟随指针、横向速度映射到 rotateY、
 *   纵向速度映射到 rotateX（各自 ±25°）、rotateZ ±8°、抬升 scale 1.02。
 *
 * 降级：全局 CSS 的 reduced-motion 块管不到 JS 写入的 transform，
 * 因此这里显式判断，开启减弱动效时仍渲染 ghost（否则拖拽物不可见）但不做形变。
 */
export interface DragGhostSpec {
  title: string;
  time: string;
  /** 卡片宽度，用来让 ghost 与源卡片同尺寸 */
  width: number;
  /** 卡片高度 */
  height: number;
  /** 与源卡片一致的主题色，形如 'rgba(...)' 或 'var(--accent-soft)' */
  background?: string;
  foreground?: string;
}

/** 1×1 透明图，用于隐藏浏览器默认的拖拽快照 */
let blankImage: HTMLImageElement | null = null;
function getBlankImage(): HTMLImageElement | null {
  if (typeof window === 'undefined') return null;
  if (!blankImage) {
    blankImage = new Image();
    blankImage.src =
      'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  }
  return blankImage;
}

/** 在 dragstart 里调用，屏蔽系统拖拽影像；ghost 由本组件接管绘制 */
export function hideNativeDragImage(event: React.DragEvent): void {
  const blank = getBlankImage();
  if (blank) event.dataTransfer.setDragImage(blank, 0, 0);
}

export default function VelocityDragGhost({ spec }: { spec: DragGhostSpec | null }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const state = useRef({
    x: 0,
    y: 0,
    targetX: 0,
    targetY: 0,
    hasTarget: false,
  });

  useEffect(() => {
    if (!spec) return;
    const host = hostRef.current;
    if (!host) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const position = state.current;
    let frame = 0;

    // 拖到窗口外时浏览器会补发 (0,0) 的 dragover，需要忽略以免 ghost 跳到左上角
    const onDragOver = (event: DragEvent) => {
      if (event.clientX === 0 && event.clientY === 0) return;
      if (!position.hasTarget) {
        position.x = event.clientX;
        position.y = event.clientY;
        position.hasTarget = true;
      }
      position.targetX = event.clientX;
      position.targetY = event.clientY;
    };

    const tick = () => {
      const previousX = position.x;
      const previousY = position.y;
      position.x += (position.targetX - position.x) * 0.45;
      position.y += (position.targetY - position.y) * 0.45;

      const velocityX = position.x - previousX;
      const velocityY = position.y - previousY;

      const rotateY = reduced ? 0 : Math.max(-25, Math.min(25, velocityX * 0.8));
      const rotateX = reduced ? 0 : Math.max(-25, Math.min(25, -velocityY * 0.8));
      const rotateZ = reduced ? 0 : Math.max(-8, Math.min(8, velocityX * 0.08));
      const scale = reduced ? 1 : 1.02;

      host.style.transform =
        `translate3d(${position.x - spec.width / 2}px, ${position.y - spec.height / 2}px, 0) ` +
        `perspective(1200px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) ` +
        `rotateZ(${rotateZ}deg) scale(${scale})`;

      frame = window.requestAnimationFrame(tick);
    };

    window.addEventListener('dragover', onDragOver, true);
    frame = window.requestAnimationFrame(tick);
    return () => {
      window.removeEventListener('dragover', onDragOver, true);
      window.cancelAnimationFrame(frame);
      position.hasTarget = false;
    };
  }, [spec]);

  if (!spec) return null;

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      className="pointer-events-none fixed left-0 top-0 z-[60] opacity-90"
      style={{ width: spec.width, height: spec.height }}
    >
      <div
        className="flex h-full w-full flex-col justify-center gap-0.5 overflow-hidden rounded-2xl border border-[var(--accent)] px-3 shadow-2xl"
        style={{
          background: spec.background ?? 'var(--surface-strong)',
          color: spec.foreground ?? 'var(--ink-body)',
        }}
      >
        <span className="text-[10px] font-bold tabular-nums opacity-70">{spec.time}</span>
        <span className="line-clamp-2 text-[12px] font-extrabold leading-tight">{spec.title}</span>
      </div>
    </div>
  );
}
