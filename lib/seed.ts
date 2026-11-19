import { prisma } from './db';

/**
 * 一次性播种：只有 `AppMeta` 里没有标记、且当前确实是空库时才写入示例数据。
 *
 * 之前用 `COUNT(*) = 0` 判断「首次启动」，用户把示例数据全删掉再重启就会被重新塞回来，
 * 像是数据没保存。改成显式标记后，播种只发生一次。
 *
 * seed 抛错时不会写标记，下次启动可以重试。
 */
export async function ensureSeededOnce(
  key: string,
  shouldSeed: () => Promise<boolean>,
  seed: () => Promise<void>,
): Promise<void> {
  const marker = await prisma.appMeta.findUnique({ where: { key } });
  if (marker) return;

  if (await shouldSeed()) await seed();

  await prisma.appMeta.upsert({
    where: { key },
    update: {},
    create: { key, value: new Date().toISOString() },
  });
}
