'use client';

import type { JSX } from 'react';
import { useTheme } from './ThemeProvider';
import type { ThemeMode } from '../../lib/theme';

const OPTIONS: ReadonlyArray<{ value: ThemeMode; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '晨光' },
  { value: 'dark', label: '深夜' },
];

export default function ThemeSwitcher({ className }: { className?: string }): JSX.Element {
  const { mode, setMode } = useTheme();

  return (
    <div
      role="group"
      aria-label="主题模式"
      className={[
        'inline-flex items-center gap-1 rounded-full border border-[color:var(--line)]',
        'bg-[color:var(--surface-soft)] p-1 backdrop-blur',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {OPTIONS.map((option) => {
        const active = option.value === mode;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => setMode(option.value)}
            className={[
              'rounded-full px-3 py-1.5 text-xs font-medium transition-colors',
              active
                ? 'bg-[color:var(--accent)] text-[color:var(--surface-strong)] shadow-sm'
                : 'text-[color:var(--ink-muted)] hover:text-[color:var(--ink-strong)]',
            ].join(' ')}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}