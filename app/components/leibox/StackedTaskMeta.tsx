'use client';
import React from 'react';
import type { LucideIcon } from 'lucide-react';

/**
 * 任务行元数据标签（fork 自 LeiBox `stacked-metadata` 的标签叠放模式）。
 * 设计参考：Gabriel · https://x.com/gabriell_lab/status/2117611847805272267/video/1
 *
 * 与原引擎的差异：
 * - 去掉了内嵌 Inter 字体与 600px 演示面板，改成可嵌进任何任务行的行内标签组；
 * - 原引擎用解析式阻尼弹簧（mass 1 / stiffness 175 / damping 20）逐帧驱动，
 *   这里用等效的 CSS 过渡（见 globals.css 的 .dm-meta-pill），几何与展开逻辑一致，
 *   但不为每一行各起一条 rAF 循环；
 * - 取色改用项目的 Aurora 语义 token，深浅主题自动适配。
 *
 * 叠放策略：非常驻标签排在左、常驻标签排在右。z 序随索引递增，
 * 因此最右侧（常驻）标签永远压在最上层，绝不会被邻项盖住。
 */
export interface StackedMetaTag {
  key: string;
  label: string;
  icon?: LucideIcon;
  tone?: 'danger' | 'warn' | 'info' | 'muted';
  /** 常驻标签不参与叠放，任何宽度下都保持完整可见 */
  pinned?: boolean;
}

const TONE: Record<NonNullable<StackedMetaTag['tone']>, string> = {
  danger: 'bg-[var(--danger-soft)] text-[var(--danger)]',
  warn: 'bg-[var(--warn-soft)] text-[var(--warn)]',
  info: 'bg-[var(--info-soft)] text-[var(--info)]',
  muted: 'bg-[var(--surface-soft)] text-[var(--ink-muted)]',
};

export default function StackedTaskMeta({
  tags,
  state = 'auto',
}: {
  tags: StackedMetaTag[];
  /** auto = 跟随整行 hover/focus；open/closed = 触屏切换后的强制态 */
  state?: 'auto' | 'open' | 'closed';
}) {
  if (tags.length === 0) return null;

  // 常驻标签排到末尾：z 序随索引递增，最右即最上层，不会被叠放遮住
  const ordered = [...tags.filter((tag) => !tag.pinned), ...tags.filter((tag) => tag.pinned)];
  const stateClass = state === 'auto' ? '' : ` dm-meta--${state}`;

  return (
    <span className={`dm-meta${stateClass}`}>
      {ordered.map((tag, index) => {
        const Icon = tag.icon;
        return (
          <span
            key={tag.key}
            className={`dm-meta-pill ${TONE[tag.tone ?? 'muted']}`}
            style={{ zIndex: index + 1 }}
          >
            {Icon ? <Icon size={10} aria-hidden="true" /> : null}
            {tag.label}
          </span>
        );
      })}
    </span>
  );
}
