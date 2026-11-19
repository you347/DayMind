import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth';
import AppShell from './components/AppShell';

export const dynamic = 'force-dynamic';

/**
 * 首页在服务端校验会话：未登录直接跳到 /login，
 * 避免客户端先渲染再闪一下「未登录」。
 */
export default async function Page() {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  return <AppShell />;
}
