import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  experimental: {
    // 当前环境会拦截 dev server fork 子进程（EPERM），
    // 改用 worker_threads 运行静态路径/页面数据 worker，绕开 spawn 限制
    workerThreads: true,
  },
};

export default nextConfig;
