'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type JSX,
  type ReactNode,
} from 'react';
import {
  applyTheme,
  readStoredThemeMode,
  resolveTheme,
  THEME_STORAGE_KEY,
  type ThemeMode,
} from '../../lib/theme';

interface ThemeContextValue {
  mode: ThemeMode;
  resolved: 'light' | 'dark';
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** 读取系统当前是否偏好深色；环境不支持时按浅色处理。 */
function systemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(DARK_QUERY).matches;
}

export function ThemeProvider({ children }: { children: ReactNode }): JSX.Element {
  // 初值固定为 system/light，保证 SSR 与首帧一致，客户端挂载后再依据存储校正。
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [resolved, setResolved] = useState<'light' | 'dark'>('light');

  /* eslint-disable react-hooks/set-state-in-effect -- 首帧必须与 SSR 一致，存储与系统偏好只能在挂载后读取，否则会 hydration mismatch */
  useEffect(() => {
    const stored = readStoredThemeMode();
    const next = resolveTheme(stored, systemPrefersDark());
    setModeState(stored);
    setResolved(next);
    applyTheme(next);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const setMode = useCallback((nextMode: ThemeMode) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextMode);
    } catch {
      // 存储不可用时仅本次生效，不阻断切换。
    }
    const next = resolveTheme(nextMode, systemPrefersDark());
    setModeState(nextMode);
    setResolved(next);
    applyTheme(next);
  }, []);

  // 仅当模式为「跟随系统」时才响应系统配色变化。
  useEffect(() => {
    if (mode !== 'system') return;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(DARK_QUERY);
    const handleChange = (event: MediaQueryListEvent) => {
      const next = event.matches ? 'dark' : 'light';
      setResolved(next);
      applyTheme(next);
    };
    query.addEventListener('change', handleChange);
    return () => query.removeEventListener('change', handleChange);
  }, [mode]);

  const value = useMemo<ThemeContextValue>(
    () => ({ mode, resolved, setMode }),
    [mode, resolved, setMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

const FALLBACK: ThemeContextValue = {
  mode: 'system',
  resolved: 'light',
  setMode: () => {},
};

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext) ?? FALLBACK;
}