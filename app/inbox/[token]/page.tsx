import InboxForm from './InboxForm';

export const metadata = {
  title: '存到 DayMind',
  // 链接本身就是凭证：不允许被搜索引擎或预览爬虫收录
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

interface InboxPageProps {
  params: Promise<{ token: string }>;
}

/** 独立页面：不套 AppShell，也不需要登录，只负责把一句话变成一条任务 */
export default async function InboxPage({ params }: InboxPageProps) {
  const { token } = await params;
  return <InboxForm token={token} />;
}
