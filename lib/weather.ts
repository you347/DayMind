import type { WeatherCurrent, WeatherDay, WeatherKind, WeatherSummary } from '@/app/types';
import { logApi } from './http';

/**
 * 天气数据优先使用 Open-Meteo（免 Key），预报域名不可达时自动回退到 wttr.in。
 * 所有网络失败都必须优雅降级，返回 available:false，绝不能阻断主流程。
 */

const GEOCODE_ENDPOINT = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const WTTR_ENDPOINT = 'https://wttr.in';
const REQUEST_TIMEOUT_MS = 4_000;
const CACHE_TTL_MS = 10 * 60 * 1000;
/** 失败结果短暂缓存，避免网络不通时每次请求都等超时 */
const FAILURE_TTL_MS = 60 * 1000;

export const DEFAULT_WEATHER_CITY = '北京';

interface WmoInfo {
  condition: string;
  kind: WeatherKind;
}

interface Place {
  name: string;
  latitude: number;
  longitude: number;
}

/** 浏览器定位得到的坐标；坐标查询结果的城市固定为「当前位置」 */
export interface WeatherCoords {
  latitude: number;
  longitude: number;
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

/** wttr.in 使用 WorldWeatherOnline 天气码，映射成与 Open-Meteo 一致的描述 */
const WWO_TABLE: Record<number, WmoInfo> = {
  113: { condition: '晴', kind: 'clear' },
  116: { condition: '多云', kind: 'cloud' },
  119: { condition: '阴', kind: 'cloud' },
  122: { condition: '阴', kind: 'cloud' },
  143: { condition: '薄雾', kind: 'fog' },
  176: { condition: '可能有阵雨', kind: 'rain' },
  179: { condition: '可能有阵雪', kind: 'snow' },
  182: { condition: '可能有雨夹雪', kind: 'rain' },
  185: { condition: '可能有冻毛毛雨', kind: 'rain' },
  200: { condition: '可能有雷阵雨', kind: 'storm' },
  227: { condition: '吹雪', kind: 'snow' },
  230: { condition: '暴风雪', kind: 'snow' },
  248: { condition: '有雾', kind: 'fog' },
  260: { condition: '冻雾', kind: 'fog' },
  263: { condition: '小毛毛雨', kind: 'rain' },
  266: { condition: '毛毛雨', kind: 'rain' },
  281: { condition: '冻毛毛雨', kind: 'rain' },
  284: { condition: '浓冻毛毛雨', kind: 'rain' },
  293: { condition: '小雨', kind: 'rain' },
  296: { condition: '小雨', kind: 'rain' },
  299: { condition: '中雨', kind: 'rain' },
  302: { condition: '中雨', kind: 'rain' },
  305: { condition: '大雨', kind: 'rain' },
  308: { condition: '大雨', kind: 'rain' },
  311: { condition: '冻雨', kind: 'rain' },
  314: { condition: '冻雨', kind: 'rain' },
  317: { condition: '雨夹雪', kind: 'rain' },
  320: { condition: '雨夹雪', kind: 'rain' },
  323: { condition: '小雪', kind: 'snow' },
  326: { condition: '小雪', kind: 'snow' },
  329: { condition: '中雪', kind: 'snow' },
  332: { condition: '中雪', kind: 'snow' },
  335: { condition: '大雪', kind: 'snow' },
  338: { condition: '大雪', kind: 'snow' },
  350: { condition: '冰粒', kind: 'snow' },
  353: { condition: '阵雨', kind: 'rain' },
  356: { condition: '阵雨', kind: 'rain' },
  359: { condition: '暴雨', kind: 'rain' },
  362: { condition: '雨夹雪', kind: 'rain' },
  365: { condition: '雨夹雪', kind: 'rain' },
  368: { condition: '阵雪', kind: 'snow' },
  371: { condition: '阵雪', kind: 'snow' },
  374: { condition: '冰粒', kind: 'snow' },
  377: { condition: '冰粒', kind: 'snow' },
  386: { condition: '雷阵雨', kind: 'storm' },
  389: { condition: '雷雨', kind: 'storm' },
  392: { condition: '雷雪', kind: 'snow' },
  395: { condition: '雷雪', kind: 'snow' },
};

interface GeocodeResponse {
  results?: {
    name?: string;
    latitude?: number;
    longitude?: number;
  }[];
}

/** Open-Meteo 的 current 字段；全部可选，温度缺失时实况整体为 null */
interface CurrentForecast {
  temperature_2m?: number;
  apparent_temperature?: number;
  relative_humidity_2m?: number;
  is_day?: number;
  weather_code?: number;
  wind_speed_10m?: number;
}

interface ForecastResponse {
  current?: CurrentForecast;
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_probability_max?: number[];
  };
}

interface WttrResponse {
  current_condition?: {
    temp_C?: string;
    FeelsLikeC?: string;
    humidity?: string;
    windspeedKmph?: string;
    weatherCode?: string;
    /** 观测地的本地时间，形如 "12:30 AM" */
    observation_time?: string;
  }[];
  weather?: {
    date?: string;
    maxtempC?: string;
    mintempC?: string;
    hourly?: {
      time?: string;
      weatherCode?: string;
      chanceofrain?: string;
    }[];
  }[];
}

interface CacheEntry {
  summary: WeatherSummary;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<WeatherSummary>>();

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

export function describeWttrCode(code: number): WmoInfo {
  return WWO_TABLE[code] ?? { condition: '天气未知', kind: 'cloud' };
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

function toNumber(value: string | undefined): number {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
}

function failureReason(error: unknown): string {
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return '天气服务请求超时';
  }
  return '天气服务暂时不可用';
}

async function fetchJson<T>(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<T> {
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

async function geocodeCity(city: string, fetchImpl: typeof fetch): Promise<Place | null> {
  const url = `${GEOCODE_ENDPOINT}?name=${encodeURIComponent(city)}&count=1&language=zh&format=json`;
  const geocode = await fetchJson<GeocodeResponse>(url, fetchImpl);
  const place = geocode.results?.[0];
  if (!place || typeof place.latitude !== 'number' || typeof place.longitude !== 'number') {
    return null;
  }
  return {
    name: place.name || city,
    latitude: place.latitude,
    longitude: place.longitude,
  };
}

function mapOpenMeteoDays(forecast: ForecastResponse): WeatherDay[] {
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

/** 严格解析字符串数值：空串或非数字返回 null，不把「缺失」误当成 0 */
function strictNumber(value: string | number | undefined): number | null {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : null;
}

/** Open-Meteo 实况；温度缺失时返回 null，界面按「无实况」降级 */
function mapOpenMeteoCurrent(forecast: ForecastResponse): WeatherCurrent | null {
  const current = forecast.current;
  const temperature = strictNumber(current?.temperature_2m);
  if (temperature === null) return null;
  const info = describeWeatherCode(current?.weather_code ?? -1);
  return {
    temperature: Math.round(temperature),
    feelsLike: Math.round(strictNumber(current?.apparent_temperature) ?? temperature),
    kind: info.kind,
    condition: info.condition,
    isDay: current?.is_day !== 0,
    humidity: strictNumber(current?.relative_humidity_2m),
    windSpeed: strictNumber(current?.wind_speed_10m),
  };
}

/**
 * wttr.in 不返回白天标记，用它给的观测地本地时间判断（6:00–18:00 算白天）。
 * 解析失败时退回服务器本地时间：本应用默认部署在用户自己的机器上，两者通常一致。
 */
function isDaylightAt(observationTime: string | undefined): boolean {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(observationTime?.trim() ?? '');
  let hour = new Date().getHours();
  if (match) {
    hour = Number(match[1]) % 12;
    if (match[3]?.toUpperCase() === 'PM') hour += 12;
  }
  return hour >= 6 && hour < 18;
}

/** wttr.in 实况；温度缺失时返回 null，界面按「无实况」降级 */
function mapWttrCurrent(data: WttrResponse): WeatherCurrent | null {
  const current = data.current_condition?.[0];
  const temperature = strictNumber(current?.temp_C);
  if (!current || temperature === null) return null;
  const info = describeWttrCode(Number.parseInt(current.weatherCode ?? '', 10));
  return {
    temperature: Math.round(temperature),
    feelsLike: Math.round(strictNumber(current.FeelsLikeC) ?? temperature),
    kind: info.kind,
    condition: info.condition,
    isDay: isDaylightAt(current.observation_time),
    humidity: strictNumber(current.humidity),
    windSpeed: strictNumber(current.windspeedKmph),
  };
}

/** 主源：Open-Meteo，失败时只记录日志并返回 available:false */
async function fetchOpenMeteo(
  city: string,
  place: Place,
  fetchImpl: typeof fetch,
): Promise<WeatherSummary> {
  try {
    const url =
      `${FORECAST_ENDPOINT}?latitude=${place.latitude}&longitude=${place.longitude}` +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=auto&forecast_days=2';
    const forecast = await fetchJson<ForecastResponse>(url, fetchImpl);
    const days = mapOpenMeteoDays(forecast);
    if (days.length === 0) {
      return { available: false, city, reason: '天气数据为空' };
    }
    return {
      available: true,
      city: place.name || city,
      source: 'open-meteo',
      current: mapOpenMeteoCurrent(forecast),
      days,
      advice: buildAdvice(days[0]),
      fetchedAt: new Date().toISOString(),
    };
  } catch (error) {
    logApi('weather', 'warn', 'open_meteo_failed', {
      city,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return { available: false, city, reason: failureReason(error) };
  }
}

function mapWttrDays(data: WttrResponse): WeatherDay[] {
  return (data.weather ?? [])
    .slice(0, 2)
    .map((day) => {
      const hourly = day.hourly ?? [];
      // 取中午 12 点的天气码代表全天，降水概率取全天最大值
      const noon = hourly.find((item) => item.time === '1200') ?? hourly[0];
      const info = describeWttrCode(Number.parseInt(noon?.weatherCode ?? '', 10));
      const precipitation = hourly.reduce(
        (max, item) => Math.max(max, toNumber(item.chanceofrain)),
        0,
      );

      return {
        date: day.date ?? '',
        kind: info.kind,
        condition: info.condition,
        temperatureMin: Math.round(toNumber(day.mintempC)),
        temperatureMax: Math.round(toNumber(day.maxtempC)),
        precipitationProbability: Math.round(precipitation),
      };
    })
    .filter((day) => day.date);
}

/** 备用源：wttr.in，优先用经纬度查询（中文城市名在 wttr 上容易超时） */
async function fetchWttr(
  city: string,
  place: Place | null,
  fetchImpl: typeof fetch,
): Promise<WeatherSummary> {
  try {
    const target = place
      ? `${place.latitude},${place.longitude}`
      : encodeURIComponent(city);
    const url = `${WTTR_ENDPOINT}/${target}?format=j1&lang=zh`;
    const data = await fetchJson<WttrResponse>(url, fetchImpl);
    const days = mapWttrDays(data);
    if (days.length === 0) {
      return { available: false, city, reason: '天气数据为空' };
    }
    return {
      available: true,
      city,
      source: 'wttr.in',
      current: mapWttrCurrent(data),
      days,
      advice: buildAdvice(days[0]),
      fetchedAt: new Date().toISOString(),
    };
  } catch (error) {
    logApi('weather', 'warn', 'wttr_failed', {
      city,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return { available: false, city, reason: failureReason(error) };
  }
}

/** 拉取天气：Open-Meteo 优先，失败自动切到 wttr.in；全部失败仍不抛异常 */
export async function fetchWeather(
  cityInput?: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<WeatherSummary> {
  const city = resolveCity(cityInput);

  let place: Place | null = null;
  let geocodeError: unknown = null;
  try {
    place = await geocodeCity(city, fetchImpl);
  } catch (error) {
    geocodeError = error;
    logApi('weather', 'warn', 'geocode_failed', {
      city,
      reason: error instanceof Error ? error.message : 'unknown',
    });
  }

  if (place) {
    const primary = await fetchOpenMeteo(city, place, fetchImpl);
    if (primary.available) return primary;

    const fallback = await fetchWttr(city, place, fetchImpl);
    if (fallback.available) return fallback;

    return { available: false, city, reason: primary.reason };
  }

  // 地理编码失败时，仍尝试让 wttr.in 直接按城市名解析
  const fallback = await fetchWttr(city, null, fetchImpl);
  if (fallback.available) return fallback;

  return {
    available: false,
    city,
    reason: geocodeError ? failureReason(geocodeError) : '没有找到这个城市',
  };
}

function cachedSummary(
  key: string,
  load: () => Promise<WeatherSummary>,
): Promise<WeatherSummary> {
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.summary);
  }

  let pending = inFlight.get(key);
  if (!pending) {
    pending = load().then((summary) => {
      cache.set(key, {
        summary,
        expiresAt: Date.now() + (summary.available ? CACHE_TTL_MS : FAILURE_TTL_MS),
      });
      return summary;
    });
    inFlight.set(key, pending);
  }

  return pending.finally(() => {
    if (inFlight.get(key) === pending) inFlight.delete(key);
  });
}

/** 带缓存的天气读取，供 API 与 AI 规划共用 */
export async function getWeatherSummary(cityInput?: string | null): Promise<WeatherSummary> {
  const key = resolveCity(cityInput);
  return cachedSummary(key, () => fetchWeather(key));
}

/** 按坐标拉取天气：Open-Meteo 优先，失败回退 wttr.in，全部失败仍不抛异常 */
export async function fetchWeatherByCoords(
  coords: WeatherCoords,
  fetchImpl: typeof fetch = fetch,
): Promise<WeatherSummary> {
  const city = '当前位置';
  const place: Place = {
    name: city,
    latitude: coords.latitude,
    longitude: coords.longitude,
  };

  const primary = await fetchOpenMeteo(city, place, fetchImpl);
  if (primary.available) return primary;

  const fallback = await fetchWttr(city, place, fetchImpl);
  if (fallback.available) return fallback;

  return { available: false, city, reason: primary.reason };
}

/** 带缓存的坐标天气读取；缓存 key 按两位小数归类，避免 GPS 抖动击穿缓存 */
export async function getWeatherSummaryByCoords(coords: WeatherCoords): Promise<WeatherSummary> {
  const key = `coords:${coords.latitude.toFixed(2)},${coords.longitude.toFixed(2)}`;
  return cachedSummary(key, () => fetchWeatherByCoords(coords));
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
  inFlight.clear();
}
