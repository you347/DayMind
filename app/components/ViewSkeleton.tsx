'use client';

/**
 * 懒加载视图的占位骨架。
 * 撑满父容器（父容器有确定高度）并保留 min-height，切换视图时不会造成布局跳动。
 */
export default function ViewSkeleton() {
  return (
    <div
      role="status"
      aria-label="正在加载视图"
      className="flex h-full min-h-[320px] w-full flex-col gap-6 p-6 sm:p-8"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="h-8 w-40 rounded-2xl bg-[var(--surface-strong)] animate-pulse" />
        <div className="h-8 w-24 rounded-full bg-[var(--surface-strong)] animate-pulse" />
      </div>
      <div className="h-4 w-64 max-w-full rounded-full bg-[var(--surface)] animate-pulse" />
      <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="min-h-[120px] rounded-[24px] bg-[var(--surface)] animate-pulse" />
        <div className="min-h-[120px] rounded-[24px] bg-[var(--surface)] animate-pulse" />
        <div className="min-h-[120px] rounded-[24px] bg-[var(--surface)] animate-pulse" />
        <div className="min-h-[120px] rounded-[24px] bg-[var(--surface)] animate-pulse" />
      </div>
    </div>
  );
}
