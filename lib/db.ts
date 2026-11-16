import { Prisma, PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/** 开发环境复用连接，避免热更新时创建过多 PrismaClient */
export const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

/** 任务查询统一带出子任务（按 position 与创建时间排序） */
export const TASK_WITH_SUBTASKS_INCLUDE: Prisma.TaskInclude = {
  subtasks: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
};
