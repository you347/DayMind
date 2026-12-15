'use client';
import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { EASE_OUT } from '@/lib/ease';
import { cn } from '@/lib/utils';

/** 壳体走一条长而几乎没有回弹的缓动；内容比壳体多一点生气 */
const CONTENT_SPRING = { type: 'spring', duration: 0.8, bounce: 0.35 } as const;

interface IslandSlotProps {
  children: ReactNode;
  className?: string;
}

/**
 * 岛体在顶栏之下展开的内容层，做法沿用 beUI Dynamic Island 的 Slot：
 * 进入时从胶囊线向下展开并去除模糊，退出时快速上收回胶囊。
 * 父组件按状态给它设置 key，状态一变旧内容退出、新内容进入。
 *
 * 内容层绝对定位铺满顶栏以下的空间、不参与尺寸计算，形变只由外壳负责：
 * 网页版与桌面悬浮窗都是外壳在变，内容层始终有自己的入场动画；
 * 外壳还没长到位时，露出多少就显示多少，看起来像是从胶囊里舒展开来。
 */
export function IslandSlot({ children, className }: IslandSlotProps) {
  const reduce = useReducedMotion();

  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -8, filter: 'blur(6px)' }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
      // 退出要快于壳体收缩，否则内容会被收缩中的壳体裁切
      exit={
        reduce
          ? { opacity: 0, transition: { duration: 0.1 } }
          : {
              opacity: 0,
              scale: 0.96,
              y: -6,
              filter: 'blur(0px)',
              transition: { duration: 0.08, ease: EASE_OUT },
            }
      }
      transition={reduce ? { duration: 0.15 } : CONTENT_SPRING}
      style={{ transformOrigin: 'top center' }}
      className={cn('absolute inset-0', className)}
    >
      {children}
    </motion.div>
  );
}
