#!/usr/bin/env node
/**
 * 本地开发会话：确保存在 `dev` 账号，签发一个新的会话 token 并打印。
 *
 * 用途：
 * - 桌面壳冒烟：DAYMIND_SMOKE_TOKEN=$(node scripts/dev-session.mjs) npm --prefix desktop run smoke
 * - 直接用 curl 调需要登录的接口：Cookie: daymind_session=<token>
 *
 * 只在本机开发库上操作，不要在共享环境运行。
 */
import { createHash, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

// 直接运行时不会自动加载 .env，先尝试读取项目根目录 .env，再退回 docker-compose 默认连接串
try {
  process.loadEnvFile?.();
} catch {
  // 没有 .env 文件时使用默认连接串
}
const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://daymind:daymind@127.0.0.1:5432/daymind?schema=public';
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const USERNAME = 'dev';
const EMAIL = 'dev@daymind.local';
const TOKEN = randomBytes(32).toString('base64url');

const user = await prisma.user.upsert({
  where: { username: USERNAME },
  update: { emailVerified: true },
  create: {
    username: USERNAME,
    email: EMAIL,
    // 不可登录的占位哈希：这个账号只用于本地调试，不设密码
    passwordHash: '!unusable',
    emailVerified: true,
    displayName: '本地调试',
  },
});

await prisma.session.create({
  data: {
    tokenHash: createHash('sha256').update(TOKEN).digest('hex'),
    userId: user.id,
    expiresAt: new Date(Date.now() + 7 * 86_400_000),
  },
});

// 只输出 token，方便 $(...) 捕获
console.log(TOKEN);
await prisma.$disconnect();
