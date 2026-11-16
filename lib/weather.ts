import type { WeatherDay, WeatherKind, WeatherSummary } from '@/app/types';
import { logApi } from './http';

/**
 * 天气数据来自 Open-Meteo（免 Key）。所有网络失败都必须优雅降级，
 * 返回 available:false，绝不能阻断主流程（AI 规划、页面加载）。
 */

const GEOCODE_ENDPOINT = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const REQUEST_TIMEOUT_MS = 4_000;
const CACHE_TTL_MS = 10 * 60 * 1000;
/** 失败结果短暂缓存，避免网络不通时每次请求都等超时 */
const FAILURE_TTL_MS = 60 * 1000;

export const DEFAULT_WEATHER_CITY = '北京';

interface WmoInfo {
  condition: string;
  kind: WeatherKind;
}

const WMO_TABLE: Record<number, WmoInfo> = {
  0: { condition: '晴', kind: 'clear' },
  1: { condition: '大部晴朗', kind: 'clear' },
  2: { condition: '多云', kind: 'cloud' },
  3: { condition: '阴', kind: 'cloud' },
  45: { condition: '有雾', kind: 'fog' },
  48: { condition: '雾凇', kind: 'fog' },
  51: { condition: '小毛毛雨', kind: 'rain' },
  53: { condition: '毛毛雨', kind: 'rain' },
  55: { condition: '浓毛毛雨', kind: 'rain' },
  56: { condition: '冻毛毛雨', kind: 'rain' },
  57: { condition: '浓冻毛毛雨', kind: 'rain' },
  61: { condition: '小雨', kind: 'rain' },
  63: { condition: '中雨', kind: 'rain' },
  65: { condition: '大雨', kind: 'rain' },
  66: { condition: '冻雨', kind: 'rain' },
  67: { condition: '强冻雨', kind: 'rain' },
  71: { condition: '小雪', kind: 'snow' },
  73: { condition: '中雪', kind: 'snow' },
  75: { condition: '大雪', kind: 'snow' },
  77: { condition: '雪粒', kind: 'snow' },
  80: { condition: '阵雨', kind: 'rain' },
  81: { condition: '强阵雨', kind: 'rain' },
  82: { condition: '暴阵雨', kind: 'rain' },
  85: { condition: '阵雪', kind: 'snow' },
  86: { condition: '强阵雪', kind: 'snow' },
  95: { condition: '雷阵雨', kind: 'storm' },
  96: { condition: '雷雨伴小冰雹', kind: 'storm' },
  99: { condition: '雷雨伴冰雹', kind: 'storm' },
};

interface GeocodeResponse {
  results?: {
    name?: string;
    latitude?: number;
    longitude?: number;
  }[];
}

interface ForecastResponse {
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_probability_max?: number[];
  };
}

interface CacheEntry {
  summary: WeatherSummary;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

/** 城市优先级：显式传入 > 服务端 WEATHER_CITY > 北京 */
export function resolveCity(input?: string | null): string {
  const trimmed = (input ?? '').trim();
  if (trimmed) return trimmed;
  const envCity = (process.env.WEATHER_CITY ?? '').trim();
  return envCity || DEFAULT_WEATHER_CITY;
}

export function describeWeatherCode(code: number): WmoInfo {
  return WMO_TABLE[code] ?? { condition: '天气未知', kind: 'cloud' };
}

/** 根据天气与温度给出一句可执行的安排建议 */
export function buildAdvice(day: {
  kind: WeatherKind;
  temperatureMin: number;
  temperatureMax: number;
  precipitationProbability: number;
}): string {
  if (day.kind === 'rain' || day.kind === 'snow' || day.kind === 'storm') {
    return '有降水可能，优先安排室内任务，出门记得带伞。';
  }
  if (day.precipitationProbability >= 50) {
    return '降水概率较高，把户外安排留一点弹性，随身带伞。';
  }
  if (day.kind === 'fog') {
    return '有雾，出行注意安全，户外安排可以适当后移。';
  }
  if (day.temperatureMax >= 32) {
    return '天气炎热，注意补水防晒，户外任务尽量放在早晚。';
  }
  if (day.temperatureMin <= 5) {
    return '气温偏低，注意保暖，户外安排尽量放在午后。';
  }
  return '天气平稳，按计划推进就好，也可以留一点户外时间。';
}

function pickNumber(values: number[] | undefined, index: number, fallback = 0): number {
  const value = values?.[index];
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
}

function mapDays(forecast: ForecastResponse): WeatherDay[] {
  const daily = forecast.daily;
  if (!daily?.time?.length) return [];

  return daily.time.map((date, index) => {
    const info = describeWeatherCode(daily.weather_code?.[index] ?? -1);
    return {
      date,
      kind: info.kind,
      condition: info.condition,
      temperatureMin: pickNumber(daily.temperature_2m_min, index),
      temperatureMax: pickNumber(daily.temperature_2m_max, index),
      precipitationProbability: pickNumber(daily.precipitation_probability_max, index),
    };
  });
}

async function fetchJson<T>(url: string, fetchImpl: typeof fetch): Promise<T> {
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

/** 拉取天气；任何失败都返回 available:false，不抛异常 */
export async function fetchWeather(
  cityInput?: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<WeatherSummary> {
  const city = resolveCity(cityInput);

  try {
    const geocodeUrl = `${GEOCODE_ENDPOINT}?name=${encodeURIComponent(city)}&count=1&language=zh&format=json`;
    const geocode = await fetchJson<GeocodeResponse>(geocodeUrl, fetchImpl);
    const place = geocode.results?.[0];
    if (!place || typeof place.latitude !== 'number' || typeof place.longitude !== 'number') {
      return { available: false, city, reason: '没有找到这个城市' };
    }

    const forecastUrl =
      `${FORECAST_ENDPOINT}?latitude=${place.latitude}&longitude=${place.longitude}` +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=auto&forecast_days=2';
    const forecast = await fetchJson<ForecastResponse>(forecastUrl, fetchImpl);
    const days = mapDays(forecast);
    if (days.length === 0) {
      return { available: false, city, reason: '天气数据为空' };
    }

    return {
      available: true,
      city: place.name || city,
      days,
      advice: buildAdvice(days[0]),
      fetchedAt: new Date().toISOString(),
    };
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
    const reason = timedOut ? '天气服务请求超时' : '天气服务暂时不可用';
    logApi('weather', 'warn', 'fetch_failed', {
      city,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return { available: false, city, reason };
  }
}

/** 带缓存的天气读取，供 API 与 AI 规划共用 */
export async function getWeatherSummary(cityInput?: string | null): Promise<WeatherSummary> {
  const key = resolveCity(cityInput);
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.summary;
  }

  const summary = await fetchWeather(key);
  cache.set(key, {
    summary,
    expiresAt: Date.now() + (summary.available ? CACHE_TTL_MS : FAILURE_TTL_MS),
  });
  return summary;
}

/** 选中目标日期的天气，找不到时退回当天 */
export function pickWeatherDay(
  summary: WeatherSummary,
  targetDate?: string,
): WeatherDay | null {
  if (!summary.available) return null;
  return summary.days.find((day) => day.date === targetDate) ?? summary.days[0] ?? null;
}

/** 拼成给模型看的一行天气摘要；不可用时返回空字符串 */
export function formatWeatherForPrompt(
  summary: WeatherSummary,
  targetDate?: string,
): string {
  const day = pickWeatherDay(summary, targetDate);
  if (!day) return '';

  const isFirstDay = summary.available && summary.days[0]?.date === day.date;
  const label = isFirstDay ? summary.city : `${summary.city}（${day.date}）`;
  return `${label}：${day.condition}，气温 ${day.temperatureMin}~${day.temperatureMax}℃，降水概率 ${day.precipitationProbability}%。${buildAdvice(day)}`;
}

/** 测试用：清空缓存 */
export function clearWeatherCache(): void {
  cache.clear();
}
