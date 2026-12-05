import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { AppError } from '../errors';

/**
 * 云端模型 Key 的加解密。
 *
 * - 主密钥来自 `SECRETS_KEY`（32 字节 base64），再经 HKDF-SHA256 派生出独立的数据密钥，
 *   这样以后想换用途（日志签名等）只要改 info，不用更换主密钥；
 * - AES-256-GCM：12 字节随机 IV + 16 字节认证标签，密文格式 `base64(iv).base64(tag).base64(cipher)`；
 * - 解密失败一律返回 null：一条坏数据不能把整个列表页打挂。
 */

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;
const HKDF_INFO = 'daymind/ai-provider';

/** 派生数据密钥：SECRETS_KEY 缺失或长度不对都视为未配置 */
function deriveKey(): Buffer {
  const raw = process.env.SECRETS_KEY;
  if (!raw) throw new AppError('SECRETS_KEY_MISSING');

  const master = Buffer.from(raw, 'base64');
  if (master.length !== KEY_BYTES) throw new AppError('SECRETS_KEY_MISSING');

  const derived = hkdfSync('sha256', master, Buffer.alloc(0), HKDF_INFO, KEY_BYTES);
  return Buffer.from(derived);
}

export function sealSecret(plain: string): string {
  const key = deriveKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

/** 解密：任何异常（缺密钥、格式不对、被篡改）都返回 null，绝不外抛 */
export function openSecret(sealed: string): string | null {
  if (!sealed) return null;

  const parts = sealed.split('.');
  if (parts.length !== 3) return null;

  try {
    const key = deriveKey();
    const iv = Buffer.from(parts[0], 'base64');
    const tag = Buffer.from(parts[1], 'base64');
    const ciphertext = Buffer.from(parts[2], 'base64');
    if (iv.length !== IV_BYTES || tag.length !== 16) return null;

    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** 列表页只展示末四位，足够用户辨认，又不泄露可用凭据 */
export function maskKey(plain: string): string {
  if (!plain) return '';
  return `••••${plain.slice(-4)}`;
}
