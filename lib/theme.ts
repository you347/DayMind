/**
 * 主题模式的读写与 DOM 应用逻辑，供 ThemeProvider 与首屏防闪烁脚本共同使用。
 * 所有 localStorage / document 访问都做容错，服务端或隐私模式下回退到「跟随系统」。
 */
export type ThemeMode = 'light' | 'dark' | 'system';

export const THEME_STORAGE_KEY = 'daymind-theme';

export function resolveTheme(mode: ThemeMode, systemPrefersDark: boolean): 'light' | 'dark' {
  if (mode === 'system') return systemPrefersDark ? 'dark' : 'light';
  return mode;
}

export function readStoredThemeMode(): ThemeMode {
  try {
    if (typeof window === 'undefined') return 'system';
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (value === 'light' || value === 'dark' || value === 'system') return value;
    return 'system';
  } catch {
    return 'system';
  }
}

export function applyTheme(resolved: 'light' | 'dark'): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', resolved === 'dark');
}