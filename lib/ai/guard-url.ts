import { isLocalUrl } from '../env';
import { AppError } from '../errors';

/**
 * 模型地址白名单校验。
 *
 * 这是 SSRF 的第一道闸：用户填的地址会被服务端直接 fetch，
 * 所以云端配置必须 https 且不能指向内网，两类配置都不能打云厂商元数据接口
 * （169.254.169.254 / metadata.* —— 一旦被读取，实例凭证就到手了）。
 */

/** 云厂商元数据服务地址，本地与云端配置一律禁止 */
const BLOCKED_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.azure.com',
]);

/** URL.hostname 对 IPv6 返回带方括号形式（[::1]），比较前统一剥掉 */
function bareHostname(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
}

export function assertProviderUrl(kind: 'local' | 'cloud', rawUrl: string): void {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new AppError('AI_PROVIDER_INVALID_URL');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AppError('AI_PROVIDER_INVALID_URL');
  }

  const host = bareHostname(url);
  if (!host) throw new AppError('AI_PROVIDER_INVALID_URL');

  // 0.0.0.0 在部分系统上会落到本机，语义含糊，两类配置都不接受
  if (host === '0.0.0.0') throw new AppError('AI_PROVIDER_INVALID_URL');

  if (BLOCKED_HOSTS.has(host)) throw new AppError('AI_PROVIDER_INVALID_URL');

  if (kind === 'cloud') {
    // 云端配置不允许明文 http，避免 Key 在链路上裸奔
    if (url.protocol !== 'https:') throw new AppError('AI_PROVIDER_INVALID_URL');

    // 回环、RFC1918 私网、IPv6 ULA / 链路本地都算内网：isLocalUrl 的判定正好复用
    if (isLocalUrl(rawUrl)) throw new AppError('AI_PROVIDER_INVALID_URL');
  }
}
