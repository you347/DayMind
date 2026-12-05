import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { logApi, ok } from '@/lib/http';
import {
  getWeatherSummary,
  getWeatherSummaryByCoords,
  resolveCity,
  type WeatherCoords,
} from '@/lib/weather';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** lat/lon 必须成对出现且在合法范围内，否则回到城市查询 */
function parseCoords(url: URL): WeatherCoords | null {
  const latText = url.searchParams.get('lat');
  const lonText = url.searchParams.get('lon');
  if (!latText?.trim() || !lonText?.trim()) return null;

  const latitude = Number(latText);
  const longitude = Number(lonText);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

/**
 * 读取天气。坐标参数优先；否则使用查询参数 city，再退回当前用户偏好里的城市。
 * 天气失败不是错误：返回 available:false，前端静默隐藏。
 */
export async function GET(request: Request): Promise<NextResponse> {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const url = new URL(request.url);
  const queryCity = (url.searchParams.get('city') ?? '').trim().slice(0, 40);
  const coords = parseCoords(url);

  try {
    if (coords) {
      return ok(await getWeatherSummaryByCoords(coords));
    }

    let city = queryCity;
    if (!city) {
      const preference = await prisma.preference.findUnique({
        where: { userId: auth.user.id },
        select: { city: true },
      });
      city = preference?.city ?? '';
    }
    return ok(await getWeatherSummary(city));
  } catch (error) {
    logApi('api/weather', 'warn', 'unavailable', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return ok({ available: false, city: resolveCity(queryCity), reason: '天气服务暂时不可用' });
  }
}
