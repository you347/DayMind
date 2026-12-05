import { NextResponse } from 'next/server';
import { z } from 'zod';
import { importBackup } from '@/lib/backup';
import { requireUser } from '@/lib/auth';
import { AppError, toErrorResponse } from '@/lib/errors';
import { fail, guardWrite, logApi, ok, readJsonBody } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

const importRequestSchema = z.object({
  backup: z.unknown(),
  mode: z.enum(['merge', 'replace']),
  confirmReplace: z.boolean().optional(),
});

export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const body = await readJsonBody(request, MAX_IMPORT_BYTES);
  if (!body.valid) {
    // readJsonBody 超限使用通用 413，这里映射为备份专用的错误码
    if (body.response.status === 413) {
      return fail(413, 'IMPORT_TOO_LARGE', '备份文件超过 10 MB');
    }
    return body.response;
  }

  const parsed = importRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    return fail(400, 'IMPORT_INVALID', '备份文件格式不合法');
  }

  const { backup, mode, confirmReplace } = parsed.data;
  if (mode === 'replace' && confirmReplace !== true) {
    return fail(400, 'IMPORT_INVALID', '覆盖导入需要 confirmReplace: true');
  }

  try {
    const result = await importBackup(auth.user.id, backup, mode);
    return ok(result);
  } catch (error) {
    if (error instanceof AppError) return toErrorResponse(error, 'api/import');
    logApi('api/import', 'error', 'import_failed', {
      userId: auth.user.id,
      mode,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'IMPORT_FAILED', '导入数据失败，请稍后重试');
  }
}