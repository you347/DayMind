import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth';
import AuthForm from './AuthForm';

export const metadata = {
  title: '登录 · DayMind',
};

export const dynamic = 'force-dynamic';

/** 已登录用户访问登录页直接回首页 */
export default async function LoginPage() {
  const user = await getSessionUser();
  if (user) redirect('/');
  return <AuthForm />;
}
