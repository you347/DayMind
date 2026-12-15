import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../useAppStore';
import { WEATHER_TTL_MS, weatherRequestKey } from '../slices/weatherSlice';
import type { Preferences, WeatherSummary } from '../../types';

const api = vi.hoisted(() => ({ requestWeather: vi.fn() }));

vi.mock('../../../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api')>();
  return { ...actual, requestWeather: api.requestWeather };
});

const AVAILABLE: WeatherSummary = {
  available: true,
  city: '北京',
  source: 'open-meteo',
  fetchedAt: '2026-12-15T02:40:00.000Z',
  days: [],
  advice: '天气平稳。',
  current: null,
};

const START = new Date(2026, 11, 15, 10, 0, 0).getTime();

function setPreferences(patch: Partial<Preferences>): void {
  useAppStore.setState({ preferences: { ...useAppStore.getState().preferences, ...patch } });
}

function load(): Promise<void> {
  return useAppStore.getState().loadWeather();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(START);
  useAppStore.setState({
    weather: null,
    weatherRetryAt: 0,
    preferences: {
      displayName: 'DayMind 用户',
      tone: 35,
      detailed: false,
      reminderSound: true,
      city: '',
      latitude: null,
      longitude: null,
      confirmBeforeApply: true,
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('weatherRequestKey', () => {
  it('有坐标按坐标，否则按城市；坐标保留四位小数', () => {
    expect(weatherRequestKey('  北京 ', null)).toBe('city:北京');
    expect(weatherRequestKey('北京', { latitude: 39.90423, longitude: 116.40741 })).toBe(
      'coords:39.9042,116.4074',
    );
  });
});

describe('weatherSlice', () => {
  it('首次拉取后缓存，新鲜期内不重复请求，过期后重新拉取', async () => {
    api.requestWeather.mockResolvedValue(AVAILABLE);

    await load();
    await load();
    expect(api.requestWeather).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().weather?.summary).toEqual(AVAILABLE);

    vi.advanceTimersByTime(WEATHER_TTL_MS - 1000);
    await load();
    expect(api.requestWeather).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(2000);
    await load();
    expect(api.requestWeather).toHaveBeenCalledTimes(2);
  });

  it('没有城市时交给服务端按默认城市查询', async () => {
    api.requestWeather.mockResolvedValue(AVAILABLE);
    await load();
    expect(api.requestWeather).toHaveBeenCalledWith(undefined, undefined);
  });

  it('保存了坐标后按坐标查询，并且立即重新拉取', async () => {
    api.requestWeather.mockResolvedValue(AVAILABLE);
    await load();
    expect(useAppStore.getState().weather?.key).toBe('city:');

    setPreferences({ latitude: 39.9, longitude: 116.4, city: '' });
    await load();
    expect(api.requestWeather).toHaveBeenLastCalledWith(undefined, { latitude: 39.9, longitude: 116.4 });
    expect(useAppStore.getState().weather?.key).toBe('coords:39.9000,116.4000');
  });

  it('切换城市后不用等缓存过期，立刻按新城市查询', async () => {
    api.requestWeather.mockResolvedValue(AVAILABLE);
    await load();

    setPreferences({ city: '上海' });
    await load();
    expect(api.requestWeather).toHaveBeenLastCalledWith('上海', undefined);
    expect(useAppStore.getState().weather?.key).toBe('city:上海');
  });

  it('拉取失败后退避一分钟：期间不重试，到期后重试，成功后清除退避', async () => {
    api.requestWeather.mockRejectedValueOnce(new Error('offline'));
    await load();
    expect(useAppStore.getState().weather).toBeNull();
    expect(useAppStore.getState().weatherRetryAt).toBe(START + 60_000);

    api.requestWeather.mockResolvedValue(AVAILABLE);
    await load();
    expect(api.requestWeather).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60_001);
    await load();
    expect(api.requestWeather).toHaveBeenCalledTimes(2);
    expect(useAppStore.getState().weather?.summary).toEqual(AVAILABLE);
    expect(useAppStore.getState().weatherRetryAt).toBe(0);
  });

  it('刷新失败时保留上一次的天气，不清空界面', async () => {
    api.requestWeather.mockResolvedValueOnce(AVAILABLE);
    await load();

    vi.advanceTimersByTime(WEATHER_TTL_MS + 1);
    api.requestWeather.mockRejectedValueOnce(new Error('offline'));
    await load();
    expect(useAppStore.getState().weather?.summary).toEqual(AVAILABLE);
  });

  it('同一地点的并发调用合并成一次请求', async () => {
    api.requestWeather.mockResolvedValue(AVAILABLE);
    await Promise.all([load(), load(), load()]);
    expect(api.requestWeather).toHaveBeenCalledTimes(1);
  });
});
