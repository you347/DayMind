import type { WeatherKind } from '../../types';

/**
 * 灵动岛的视觉常量。
 *
 * 颜色一律写成具体色值，不用 Tailwind 色阶：岛固定是黑色底、不跟随应用主题，
 * 而深色主题会把 slate、indigo 等色阶类名重映射成更暗的颜色，放在黑底上几乎看不见。
 */

/** 外壳圆角。全程不变：浏览器自动把它限制到高度的一半，胶囊与圆角矩形之间随尺寸自然过渡 */
export const ISLAND_RADIUS = 32;

/** 外壳形变：一长段几乎不回弹的弹簧（做法同 beUI 的 Dynamic Island） */
export const ISLAND_SHELL_SPRING = { type: 'spring', duration: 0.6, bounce: 0.16 } as const;

/** 岛的底色。纯黑不透明，与 iPhone 灵动岛一致 */
export const ISLAND_INK = '#000000';

/** 需要强调的三种事项：到点与提醒、专注进行中、全部完成 */
export const ISLAND_TONE = {
  alert: '#FFD60A',
  focus: '#5A6AF2',
  done: '#30D158',
} as const;

/**
 * 外壳的描边与投影。
 * 描边跟随正在进行的事项换色，没有事项时只是一圈几乎看不见的浅灰；
 * 投影控制在窗口留白以内，不会被透明窗口的边缘裁出一道硬边。
 */
export function islandShellShadow(tone: keyof typeof ISLAND_TONE | null): string {
  const keyline = tone ? `${ISLAND_TONE[tone]}8c` : 'rgba(255,255,255,0.09)';
  return [
    `inset 0 0 0 1px ${keyline}`,
    'inset 0 1px 0 rgba(255,255,255,0.05)',
    '0 8px 20px -8px rgba(0,0,0,0.78)',
    '0 2px 6px rgba(0,0,0,0.22)',
  ].join(', ');
}

/** 有颜色的事项卡的底色：颜色集中在左侧图标处，向右淡出到中性 */
export function islandTintWash(tone: keyof typeof ISLAND_TONE): string {
  return `radial-gradient(90% 150% at 0% 50%, ${ISLAND_TONE[tone]}3d 0%, rgba(255,255,255,0.05) 62%)`;
}

/** 天气卡的底色：按天气种类取一种颜色，从左上角淡淡晕开 */
export const WEATHER_WASH: Record<WeatherKind, { day: string; night: string }> = {
  clear: { day: '#2f7cf6', night: '#5b5bd6' },
  cloud: { day: '#64748b', night: '#46536b' },
  rain: { day: '#1f9fd6', night: '#1b7fb8' },
  snow: { day: '#7fb8d8', night: '#5f93b8' },
  fog: { day: '#7c8797', night: '#55606f' },
  storm: { day: '#7c5cf0', night: '#5f43c4' },
};

export function weatherWash(kind: WeatherKind, isDay: boolean): string {
  const wash = WEATHER_WASH[kind];
  return `radial-gradient(130% 120% at 0% 0%, ${isDay ? wash.day : wash.night}b3 0%, rgba(255,255,255,0.03) 68%)`;
}
