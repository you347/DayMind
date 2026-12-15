import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildAdvice,
  clearWeatherCache,
  describeWeatherCode,
  fetchWeather,
  formatWeatherForPrompt,
  getWeatherSummary,
  resolveCity,
} from './weather';

const GEOCODE = { results: [{ name: '北京', latitude: 39.9, longitude: 116.4 }] };

const FORECAST = {
  daily: {
    time: ['2026-11-16', '2026-11-17'],
    weather_code: [61, 0],
    temperature_2m_max: [15.6, 18.2],
    temperature_2m_min: [8.2, 7.4],
    precipitation_probability_max: [80, 5],
  },
  current: {
    time: '2026-11-16T14:00',
    temperature_2m: 12.4,
    relative_humidity_2m: 72,
    apparent_temperature: 10.6,
    is_day: 1,
    precipitation: 0,
    weather_code: 61,
    wind_speed_10m: 9.8,
  },
};

const WTTR = {
  current_condition: [
    {
      temp_C: '6',
      FeelsLikeC: '4',
      humidity: '88',
      windspeedKmph: '12',
      weatherCode: '293',
      observation_time: '09:00 PM',
    },
  ],
  weather: [
    {
      date: '2026-11-16',
      maxtempC: '7',
      mintempC: '5',
      hourly: [
        { time: '0', weatherCode: '113', chanceofrain: '10' },
        { time: '1200', weatherCode: '119', chanceofrain: '60' },
      ],
    },
    {
      date: '2026-11-17',
      maxtempC: '9',
      mintempC: '3',
      hourly: [{ time: '1200', weatherCode: '113', chanceofrain: '0' }],
    },
  ],
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createFetch(): ReturnType<typeof vi.fn> {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    return url.includes('geocoding-api') ? jsonResponse(GEOCODE) : jsonResponse(FORECAST);
  });
}

beforeEach(() => {
  clearWeatherCache();
  delete process.env.WEATHER_CITY;
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.WEATHER_CITY;
});

describe('resolveCity', () => {
  it('显式城市优先，其次环境变量，最后默认北京', () => {
    expect(resolveCity('上海')).toBe('上海');
    expect(resolveCity('  ')).toBe('北京');

    process.env.WEATHER_CITY = '杭州';
    expect(resolveCity('')).toBe('杭州');
  });
});

describe('describeWeatherCode', () => {
  it('映射常见 WMO 天气码', () => {
    expect(describeWeatherCode(0)).toEqual({ condition: '晴', kind: 'clear' });
    expect(describeWeatherCode(61).kind).toBe('rain');
    expect(describeWeatherCode(75).kind).toBe('snow');
    expect(describeWeatherCode(95).kind).toBe('storm');
    expect(describeWeatherCode(999).condition).toBe('天气未知');
  });
});

describe('buildAdvice', () => {
  it('按天气与温度给出建议', () => {
    expect(
      buildAdvice({ kind: 'rain', temperatureMin: 10, temperatureMax: 16, precipitationProbability: 80 }),
    ).toContain('室内');
    expect(
      buildAdvice({ kind: 'clear', temperatureMin: 26, temperatureMax: 34, precipitationProbability: 0 }),
    ).toContain('炎热');
    expect(
      buildAdvice({ kind: 'clear', temperatureMin: 2, temperatureMax: 9, precipitationProbability: 0 }),
    ).toContain('保暖');
    expect(
      buildAdvice({ kind: 'cloud', temperatureMin: 12, temperatureMax: 20, precipitationProbability: 10 }),
    ).toContain('平稳');
  });
});

describe('fetchWeather', () => {
  it('成功时返回两天的天气摘要', async () => {
    const fetchImpl = createFetch();
    const summary = await fetchWeather('北京', fetchImpl as unknown as typeof fetch);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(summary.available).toBe(true);
    if (!summary.available) return;

    expect(summary.city).toBe('北京');
    expect(summary.source).toBe('open-meteo');
    expect(summary.days).toHaveLength(2);
    expect(summary.days[0]).toMatchObject({
      date: '2026-11-16',
      condition: '小雨',
      temperatureMin: 8,
      temperatureMax: 16,
      precipitationProbability: 80,
    });
    expect(summary.advice).toContain('室内');
    // 灵动岛待机态要显示实时温度：请求里必须带上 current，并把实况映射出来
    expect(String(fetchImpl.mock.calls[1][0])).toContain('current=temperature_2m');
    expect(summary.current).toEqual({
      temperature: 12,
      feelsLike: 11,
      kind: 'rain',
      condition: '小雨',
      isDay: true,
      humidity: 72,
      windSpeed: 9.8,
    });
  });

  it('主源失败时自动回退 wttr.in', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('geocoding-api')) return jsonResponse(GEOCODE);
      if (url.includes('api.open-meteo.com')) {
        return new Response('upstream error', { status: 503 });
      }
      return jsonResponse(WTTR);
    });

    const summary = await fetchWeather('北京', fetchImpl as unknown as typeof fetch);

    expect(summary.available).toBe(true);
    if (!summary.available) return;
    expect(summary.source).toBe('wttr.in');
    expect(summary.days).toHaveLength(2);
    expect(summary.days[0]).toMatchObject({
      date: '2026-11-16',
      condition: '阴',
      kind: 'cloud',
      temperatureMin: 5,
      temperatureMax: 7,
      precipitationProbability: 60,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    // 备用源同样给出实况；wttr.in 没有白天标记，按观测地时间 21:00 判定为夜间
    expect(summary.current).toEqual({
      temperature: 6,
      feelsLike: 4,
      kind: 'rain',
      condition: '小雨',
      isDay: false,
      humidity: 88,
      windSpeed: 12,
    });
  });

  it('城市不存在时优雅降级', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ results: [] }));
    const summary = await fetchWeather('不存在的城市', fetchImpl as unknown as typeof fetch);

    expect(summary.available).toBe(false);
    if (summary.available) return;
    expect(summary.reason).toContain('城市');
  });

  it('网络失败时不抛异常', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('network down');
    });
    const summary = await fetchWeather('北京', fetchImpl as unknown as typeof fetch);

    expect(summary.available).toBe(false);
    if (summary.available) return;
    expect(summary.reason).toBe('天气服务暂时不可用');
  });

  it('命中缓存后不重复请求', async () => {
    const fetchImpl = createFetch();
    vi.stubGlobal('fetch', fetchImpl);

    const first = await getWeatherSummary('北京');
    const second = await getWeatherSummary('北京');

    expect(first.available).toBe(true);
    expect(second.available).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('数据源没有实况时 current 为 null，但逐日预报照常可用', async () => {
    const forecastOnly = { daily: FORECAST.daily };
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      return jsonResponse(url.includes('geocoding-api') ? GEOCODE : forecastOnly);
    });

    const summary = await fetchWeather('北京', fetchImpl as unknown as typeof fetch);

    expect(summary.available).toBe(true);
    if (!summary.available) return;
    expect(summary.current).toBeNull();
    expect(summary.days).toHaveLength(2);
  });

  it('缓存未命中时合并同一城市的并发请求', async () => {
    const fetchImpl = createFetch();
    vi.stubGlobal('fetch', fetchImpl);

    const results = await Promise.all([
      getWeatherSummary('北京'),
      getWeatherSummary('北京'),
      getWeatherSummary('北京'),
    ]);

    expect(results.every((summary) => summary.available)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('formatWeatherForPrompt', () => {
  it('按目标日期选天气并生成提示词', async () => {
    const summary = await fetchWeather('北京', createFetch() as unknown as typeof fetch);
    if (!summary.available) throw new Error('mock 数据应当可用');

    expect(formatWeatherForPrompt(summary)).toContain('北京');
    expect(formatWeatherForPrompt(summary)).toContain('小雨');

    const tomorrow = formatWeatherForPrompt(summary, '2026-11-17');
    expect(tomorrow).toContain('2026-11-17');
    expect(tomorrow).toContain('晴');
  });

  it('不可用时返回空字符串', () => {
    expect(
      formatWeatherForPrompt({ available: false, city: '北京', reason: '不可用' }),
    ).toBe('');
  });
});
