'use client';
import { useEffect } from 'react';
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Sun,
} from 'lucide-react';
import type { WeatherCoords } from '../../lib/api';
import { useAppStore } from '../store/useAppStore';
import { weatherRequestKey } from '../store/slices/weatherSlice';
import { WeatherKind } from '../types';

const KIND_ICON: Record<WeatherKind, typeof Sun> = {
  clear: Sun,
  cloud: Cloud,
  rain: CloudRain,
  snow: CloudSnow,
  fog: CloudFog,
  storm: CloudLightning,
};

const KIND_COLOR: Record<WeatherKind, string> = {
  clear: 'text-amber-500',
  cloud: 'text-slate-400',
  rain: 'text-blue-500',
  snow: 'text-sky-400',
  fog: 'text-slate-400',
  storm: 'text-indigo-500',
};

/** 定位失败也静默回退，不阻塞天气卡片 */
function getBrowserCoords(): Promise<WeatherCoords | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        }),
      () => resolve(null),
      { timeout: 8000, maximumAge: 600000, enableHighAccuracy: false },
    );
  });
}

/**
 * 聊天页顶部的今日天气卡片；天气不可用时整体隐藏。
 * 数据来自全局天气状态，与灵动岛共用同一份缓存，切换视图时不会重复请求。
 */
export default function WeatherCard() {
  const city = useAppStore((state) => state.preferences.city);
  const latitude = useAppStore((state) => state.preferences.latitude);
  const longitude = useAppStore((state) => state.preferences.longitude);
  const updatePreferences = useAppStore((state) => state.updatePreferences);
  const weather = useAppStore((state) => state.weather);
  const loadWeather = useAppStore((state) => state.loadWeather);

  // 只采用与当前定位一致的结果：切换城市后，旧地点的天气不会闪现
  const requestKey = weatherRequestKey(
    city,
    latitude != null && longitude != null ? { latitude, longitude } : null,
  );
  const summary = weather?.key === requestKey ? weather.summary : null;

  useEffect(() => {
    let active = true;

    const load = async () => {
      // 既没有城市也没有坐标时尝试浏览器定位；授权成功后自动保存坐标，后续直接按坐标查询
      if (!city.trim() && !(latitude != null && longitude != null)) {
        const geo = await getBrowserCoords();
        if (!active) return;
        if (geo) {
          updatePreferences({
            latitude: Number(geo.latitude.toFixed(4)),
            longitude: Number(geo.longitude.toFixed(4)),
            city: '',
          });
        }
      }
      if (active) void loadWeather();
    };

    void load();

    return () => {
      active = false;
    };
  }, [city, latitude, longitude, loadWeather, updatePreferences]);

  if (!summary || !summary.available) return null;
  const today = summary.days[0];
  if (!today) return null;

  // 有实况时优先展示实况（当前天气、当前气温），否则退回当日预报
  const current = summary.current;
  const kind = current?.kind ?? today.kind;
  const Icon = KIND_ICON[kind];

  return (
    <div className="shrink-0 px-6 md:px-10 pt-6">
      <div
        className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-white/60 backdrop-blur-xl border border-white/80 rounded-2xl px-4 py-2.5 shadow-sm w-fit max-w-full animate-in fade-in"
        data-testid="weather-card"
      >
        <span className="flex items-center gap-2 text-sm font-bold text-slate-700">
          <Icon size={18} className={KIND_COLOR[kind]} />
          {summary.city} · {current?.condition ?? today.condition}
        </span>
        {current && (
          <span
            className="text-sm font-extrabold text-blue-600"
            title={current.feelsLike !== current.temperature ? `体感 ${current.feelsLike}°` : undefined}
          >
            现在 {current.temperature}°
          </span>
        )}
        <span className="text-xs font-bold text-blue-600">
          {today.temperatureMin}° ~ {today.temperatureMax}°
        </span>
        {current?.humidity != null && (
          <span className="text-[11px] text-slate-400">湿度 {current.humidity}%</span>
        )}
        <span className="text-[11px] text-slate-400">降水 {today.precipitationProbability}%</span>
        <span className="text-[11px] text-slate-400 hidden md:inline">{summary.advice}</span>
      </div>
    </div>
  );
}
