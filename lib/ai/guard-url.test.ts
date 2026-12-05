import { describe, expect, it } from 'vitest';
import { AppError } from '../errors';
import { assertProviderUrl } from './guard-url';

const invalid = (kind: 'local' | 'cloud', url: string) => () => assertProviderUrl(kind, url);

describe('assertProviderUrl', () => {
  it('云端 + https 公网地址通过', () => {
    expect(invalid('cloud', 'https://api.deepseek.com/v1')).not.toThrow();
    expect(invalid('cloud', 'https://dashscope.aliyuncs.com/compatible-mode/v1')).not.toThrow();
  });

  it('云端必须 https，明文 http 拒绝', () => {
    expect(invalid('cloud', 'http://api.deepseek.com/v1')).toThrowError(AppError);
  });

  it('云端指向私网 / 回环拒绝（SSRF）', () => {
    expect(invalid('cloud', 'https://192.168.1.5/v1')).toThrowError(AppError);
    expect(invalid('cloud', 'https://10.0.0.8/v1')).toThrowError(AppError);
    expect(invalid('cloud', 'https://127.0.0.1/v1')).toThrowError(AppError);
    expect(invalid('cloud', 'https://[::1]/v1')).toThrowError(AppError);
  });

  it('本地配置允许 http 与私网 / 回环', () => {
    expect(invalid('local', 'http://127.0.0.1:11434/v1')).not.toThrow();
    expect(invalid('local', 'http://192.168.1.5:8080/v1')).not.toThrow();
    expect(invalid('local', 'http://localhost:8080/v1')).not.toThrow();
    expect(invalid('local', 'http://10.1.2.3/v1')).not.toThrow();
  });

  it('两类配置都拒绝云厂商元数据地址', () => {
    expect(invalid('local', 'http://169.254.169.254/latest/meta-data')).toThrowError(AppError);
    expect(invalid('cloud', 'https://169.254.169.254/latest/meta-data')).toThrowError(AppError);
    expect(invalid('local', 'http://metadata.google.internal/v1')).toThrowError(AppError);
    expect(invalid('cloud', 'https://metadata.google.internal/v1')).toThrowError(AppError);
    expect(invalid('cloud', 'https://metadata.azure.com/v1')).toThrowError(AppError);
  });

  it('两类配置都拒绝 0.0.0.0', () => {
    expect(invalid('local', 'http://0.0.0.0:8080/v1')).toThrowError(AppError);
    expect(invalid('cloud', 'https://0.0.0.0/v1')).toThrowError(AppError);
  });

  it('非 http(s) 协议与非法 URL 拒绝', () => {
    expect(invalid('local', 'ftp://127.0.0.1/v1')).toThrowError(AppError);
    expect(invalid('cloud', 'file:///etc/passwd')).toThrowError(AppError);
    expect(invalid('local', 'not-a-url')).toThrowError(AppError);
  });

  it('错误码统一为 AI_PROVIDER_INVALID_URL', () => {
    try {
      assertProviderUrl('cloud', 'http://api.example.com/v1');
    } catch (error) {
      expect((error as AppError).code).toBe('AI_PROVIDER_INVALID_URL');
    }
  });
});
