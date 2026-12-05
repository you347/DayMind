'use client';
import { useEffect, useState } from 'react';
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Sun,
} from 'lucide-react';
import { requestWeather, type WeatherCoords } from '../../lib/api';
import { useAppStore } from '../store/useAppStore';
import { WeatherKind, WeatherSummary } from '../types';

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

/** 聊天页顶部的今日天气卡片；天气不可用时整体隐藏 */
export default function WeatherCard() {
  const city = useAppStore((state) => state.preferences.city);
  const latitude = useAppStore((state) => state.preferences.latitude);
  const longitude = useAppStore((state) => state.preferences.longitude);
  const updatePreferences = useAppStore((state) => state.updatePreferences);
  // 连同请求标识一起存，切换城市/坐标时旧数据不会闪现
  const [payload, setPayload] = useState<{ key: string; summary: WeatherSummary } | null>(null);

  const requestKey =
    latitude != null && longitude != null
      ? `coords:${latitude.toFixed(4)},${longitude.toFixed(4)}`
      : `city:${city}`;

  useEffect(() => {
    let active = true;

    const load = async () => {
      let next: WeatherSummary;
      if (latitude != null && longitude != null) {
        next = await requestWeather(undefined, { latitude, longitude });
      } else if (city.trim()) {
        next = await requestWeather(city);
      } else {
        // 无城市也无坐标时尝试浏览器定位；授权成功后自动保存坐标，后续直接按坐标查询
        const geo = await getBrowserCoords();
        if (geo) {
          updatePreferences({
            latitude: Number(geo.latitude.toFixed(4)),
            longitude: Number(geo.longitude.toFixed(4)),
            city: '',
          });
          next = await requestWeather(undefined, geo);
        } else {
          next = await requestWeather(city);
        }
      }
      if (active) setPayload({ key: requestKey, summary: next });
    };

    void load().catch(() => undefined);

    return () => {
      active = false;
    };
  }, [city, latitude, longitude, requestKey, updatePreferences]);

  if (!payload || payload.key !== requestKey || !payload.summary.available) return null;
  const summary = payload.summary;
  const today = summary.days[0];
  if (!today) return null;

  const Icon = KIND_ICON[today.kind];

  return (
    <div className="shrink-0 px-6 md:px-10 pt-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-white/60 backdrop-blur-xl border border-white/80 rounded-2xl px-4 py-2.5 shadow-sm w-fit max-w-full animate-in fade-in">
        <span className="flex items-center gap-2 text-sm font-bold text-slate-700">
          <Icon size={18} className={KIND_COLOR[today.kind]} />
          {summary.city} · {today.condition}
        </span>
        <span className="text-xs font-bold text-blue-600">
          {today.temperatureMin}° ~ {today.temperatureMax}°
        </span>
        <span className="text-[11px] text-slate-400">降水 {today.precipitationProbability}%</span>
        <span className="text-[11px] text-slate-400 hidden md:inline">{summary.advice}</span>
      </div>
    </div>
  );
}