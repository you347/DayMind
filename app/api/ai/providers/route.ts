import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { createProvider, listProviders } from '@/lib/ai/providers';
import { toErrorResponse } from '@/lib/errors';
import { fail, guardWrite, logApi, ok, readJsonBody } from '@/lib/http';
import { aiProviderCreateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SCOPE = 'api/ai/providers';

/** 列出当前用户的模型配置（Key 只回末四位） */
export async function GET(): Promise<NextResponse> {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  try {
    return ok({ providers: await listProviders(auth.user.id) });
  } catch (error) {
    logApi(SCOPE, 'error', 'list_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return toErrorResponse(error, SCOPE);
  }
}

/** 新增模型配置：apiKey 只写不读，服务端加密后才落库 */
export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = aiProviderCreateSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_REQUEST',
      `模型配置参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  try {
    const provider = await createProvider(auth.user.id, parsed.data);
    logApi(SCOPE, 'info', 'created', {
      userId: auth.user.id,
      providerId: provider.id,
      kind: provider.kind,
      isDefault: provider.isDefault,
    });
    return ok({ provider });
  } catch (error) {
    return toErrorResponse(error, SCOPE);
  }
}
