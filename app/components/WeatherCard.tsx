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
import { requestWeather } from '../../lib/api';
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

/** 聊天页顶部的今日天气卡片；天气不可用时整体隐藏 */
export default function WeatherCard() {
  const city = useAppStore((state) => state.preferences.city);
  // 连同城市一起存，切换城市时旧数据不会闪现
  const [payload, setPayload] = useState<{ city: string; summary: WeatherSummary } | null>(null);

  useEffect(() => {
    let active = true;

    void requestWeather(city)
      .then((next) => {
        if (active) setPayload({ city, summary: next });
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [city]);

  if (!payload || payload.city !== city || !payload.summary.available) return null;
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
