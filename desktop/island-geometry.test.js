import { describe, expect, it } from 'vitest';
import { clampToArea, isPointOverRect } from './island-geometry';

const SCREEN = { x: 0, y: 0, width: 1920, height: 1032 };

describe('clampToArea', () => {
  it('位置本来就在范围内时原样返回', () => {
    expect(clampToArea(730, 0, 460, 80, SCREEN)).toEqual({ x: 730, y: 0, width: 460, height: 80 });
  });

  it('被拖出左边缘或上边缘时贴回边缘，岛不会跑到屏幕外', () => {
    expect(clampToArea(-300, -60, 460, 80, SCREEN)).toMatchObject({ x: 0, y: 0 });
  });

  it('被拖出右边缘或下边缘（任务栏）时贴回内侧', () => {
    expect(clampToArea(1800, 1000, 460, 80, SCREEN)).toMatchObject({ x: 1460, y: 952 });
  });

  it('工作区不从原点开始时（副显示器）按它自己的边界计算', () => {
    const second = { x: 1920, y: 100, width: 1920, height: 980 };
    expect(clampToArea(1920, 0, 660, 116, second)).toMatchObject({ x: 1920, y: 100 });
    expect(clampToArea(4200, 1200, 660, 116, second)).toMatchObject({ x: 3180, y: 964 });
  });

  it('区域比工作区还大时贴着左上角放下', () => {
    const tiny = { x: 0, y: 0, width: 800, height: 400 };
    expect(clampToArea(500, 300, 980, 472, tiny)).toMatchObject({ x: 0, y: 0 });
  });

  it('返回的尺寸等于传入的尺寸', () => {
    const result = clampToArea(-9999, -9999, 980, 472, SCREEN);
    expect(result.width).toBe(980);
    expect(result.height).toBe(472);
  });
});

describe('isPointOverRect', () => {
  const rect = { x: 100, y: 50, width: 200, height: 100 };

  it('矩形内的点算在内', () => {
    expect(isPointOverRect({ x: 100, y: 50 }, rect)).toBe(true);
    expect(isPointOverRect({ x: 299, y: 149 }, rect)).toBe(true);
  });

  it('矩形外的点，以及正好落在右边界、下边界上的点，都不算在内', () => {
    expect(isPointOverRect({ x: 99, y: 100 }, rect)).toBe(false);
    expect(isPointOverRect({ x: 300, y: 100 }, rect)).toBe(false);
    expect(isPointOverRect({ x: 150, y: 150 }, rect)).toBe(false);
  });
});
