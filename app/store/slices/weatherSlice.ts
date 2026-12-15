// app/store/slices/weatherSlice.ts
import type { StateCreator } from 'zustand';
import { requestWeather, type WeatherCoords } from '../../../lib/api';
import type { AppState, WeatherSlice } from '../types';

/** 与服务端天气缓存同频：10 分钟内的数据视为新鲜 */
export const WEATHER_TTL_MS = 10 * 60 * 1000;
/** 拉取失败后的重试间隔：失败不打断使用，但也不必让每个调用方立刻重试 */
const WEATHER_RETRY_MS = 60 * 1000;

/**
 * 天气请求的定位标识：有坐标按坐标，否则按城市。
 * 城市或坐标任一变化都视为换了一个地方，旧数据不再匹配。
 */
export function weatherRequestKey(city: string, coords: WeatherCoords | null): string {
  if (coords) return `coords:${coords.latitude.toFixed(4)},${coords.longitude.toFixed(4)}`;
  return `city:${city.trim()}`;
}

/** 进行中的请求：同一地点的并发调用（定时刷新与偏好变化同时触发）合并成一次 */
let inflight: { key: string; promise: Promise<void> } | null = null;

export const createWeatherSlice: StateCreator<AppState, [], [], WeatherSlice> = (set, get) => {
  const request = async (key: string, coords: WeatherCoords | null, city: string): Promise<void> => {
    try {
      // 城市为空时不传参数，由服务端按默认城市查询
      const summary = await requestWeather(
        coords || !city.trim() ? undefined : city,
        coords ?? undefined,
      );
      // 成功时清掉退避；失败时保留上一次的天气——过期的天气也比空白有用
      set({ weather: { key, summary, loadedAt: Date.now() }, weatherRetryAt: 0 });
    } catch {
      set({ weatherRetryAt: Date.now() + WEATHER_RETRY_MS });
    } finally {
      if (inflight?.key === key) inflight = null;
    }
  };

  return {
    weather: null,
    weatherRetryAt: 0,

    loadWeather: async () => {
      const { preferences, weather, weatherRetryAt } = get();
      const coords =
        preferences.latitude != null && preferences.longitude != null
          ? { latitude: preferences.latitude, longitude: preferences.longitude }
          : null;
      const key = weatherRequestKey(preferences.city, coords);

      // 数据仍然新鲜，或上次刚失败过（退避中），都不再发请求
      const age = weather?.key === key ? Date.now() - weather.loadedAt : Number.POSITIVE_INFINITY;
      if (age < WEATHER_TTL_MS || Date.now() < weatherRetryAt) return;

      if (inflight?.key === key) return inflight.promise;
      const promise = request(key, coords, preferences.city);
      inflight = { key, promise };
      await promise;
    },
  };
};
