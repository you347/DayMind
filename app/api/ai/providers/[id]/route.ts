import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { deleteProvider, updateProvider } from '@/lib/ai/providers';
import { toErrorResponse } from '@/lib/errors';
import { fail, guardWrite, logApi, ok, readJsonBody } from '@/lib/http';
import { aiProviderUpdateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SCOPE = 'api/ai/providers';

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const { id } = await context.params;
  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = aiProviderUpdateSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_REQUEST',
      `模型配置参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  try {
    const provider = await updateProvider(auth.user.id, id, parsed.data);
    logApi(SCOPE, 'info', 'updated', {
      userId: auth.user.id,
      providerId: provider.id,
      isDefault: provider.isDefault,
    });
    return ok({ provider });
  } catch (error) {
    return toErrorResponse(error, SCOPE);
  }
}

export async function DELETE(request: Request, context: RouteContext): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const { id } = await context.params;

  try {
    await deleteProvider(auth.user.id, id);
    logApi(SCOPE, 'info', 'deleted', { userId: auth.user.id, providerId: id });
    return ok({ deleted: true });
  } catch (error) {
    return toErrorResponse(error, SCOPE);
  }
}
