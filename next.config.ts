import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV === 'development';

/**
 * 应用只用同源接口与本地静态资源，CSP 可以收得比较紧：
 * - script 需要 'unsafe-inline'（Next 的内联 hydration 数据），开发环境额外放开 eval 与 HMR 的 ws；
 * - connect 只允许自身，开发环境放开 ws/http 供热更新使用。
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? ' ws: http: https:' : ''}`,
  "media-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

// 只在生产环境下发 HSTS，避免本地 http 调试被浏览器记住
if (!isDev) {
  securityHeaders.push({
    key: 'Strict-Transport-Security',
    value: 'max-age=31536000',
  });
}

const nextConfig: NextConfig = {
  // 桌面安装包内置运行时：产物自带最小 node_modules 与 server.js
  output: 'standalone',
  // Prisma 查询引擎在运行时按文件路径加载，不被依赖图追踪，需显式打包
  outputFileTracingIncludes: {
    '/*': ['./node_modules/.prisma/client/**/*'],
  },
  // 不暴露 X-Powered-By，减少指纹信息
  poweredByHeader: false,
  /**
   * Next 16 默认只允许 dev server 自身 origin 访问 `/_next/*` 开发资源。
   * 用 IP（127.0.0.1）打开页面时，HMR 与部分 dev 资源会被判为跨源并 403，
   * 表现就是「页面能看，按钮点了没反应」——因为客户端根本没 hydrate。
   * 本地开发同时放行 localhost 与 127.0.0.1（含局域网调试用的机器名）。
   */
  allowedDevOrigins: ['localhost', '127.0.0.1'],
  experimental: {
    // 当前环境会拦截 dev server fork 子进程（EPERM），
    // 改用 worker_threads 运行静态路径/页面数据 worker，绕开 spawn 限制
    workerThreads: true,
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
