import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { logApi, ok } from '@/lib/http';
import { getWeatherSummary, resolveCity } from '@/lib/weather';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 读取天气。优先使用查询参数 city，否则读取偏好中的城市。
 * 天气失败不是错误：返回 available:false，前端静默隐藏。
 */
export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const queryCity = (url.searchParams.get('city') ?? '').trim().slice(0, 40);

  try {
    let city = queryCity;
    if (!city) {
      const preference = await prisma.preference.findUnique({ where: { id: 'default' } });
      city = preference?.city ?? '';
    }
    return ok(await getWeatherSummary(city));
  } catch (error) {
    logApi('api/weather', 'warn', 'unavailable', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return ok({ available: false, city: resolveCity(queryCity), reason: '天气服务暂时不可用' });
  }
}
