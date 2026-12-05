import { describe, expect, it } from 'vitest';
import { isLocalUrl, normalizeAiUrl } from './env';

describe('normalizeAiUrl', () => {
  it('补全根地址的 chat/completions 路径', () => {
    expect(normalizeAiUrl('http://127.0.0.1:11434')).toBe(
      'http://127.0.0.1:11434/v1/chat/completions',
    );
    expect(normalizeAiUrl('http://127.0.0.1:11434/')).toBe(
      'http://127.0.0.1:11434/v1/chat/completions',
    );
  });

  it('保留 /v1 前缀并补全路径', () => {
    expect(normalizeAiUrl('http://127.0.0.1:11434/v1')).toBe(
      'http://127.0.0.1:11434/v1/chat/completions',
    );
  });

  it('完整地址保持不变', () => {
    const url = 'https://api.example.com/v1/chat/completions';
    expect(normalizeAiUrl(url)).toBe(url);
  });

  it('自定义路径下的 /v1 也会补全', () => {
    expect(normalizeAiUrl('https://api.example.com/openai/v1')).toBe(
      'https://api.example.com/openai/v1/chat/completions',
    );
  });
});

describe('isLocalUrl', () => {
  it('识别本机地址（含 IPv6 方括号形式）', () => {
    expect(isLocalUrl('http://127.0.0.1:8080/v1')).toBe(true);
    expect(isLocalUrl('http://localhost:11434/v1')).toBe(true);
    expect(isLocalUrl('http://[::1]:8080/v1')).toBe(true);
  });

  it('识别局域网私有网段：llama.cpp / Ollama 常在另一台机器', () => {
    expect(isLocalUrl('http://192.168.1.20:8080/v1')).toBe(true);
    expect(isLocalUrl('http://10.0.0.5:11434/v1')).toBe(true);
    expect(isLocalUrl('http://172.16.3.9:8080/v1')).toBe(true);
    expect(isLocalUrl('http://172.31.255.1:8080/v1')).toBe(true);
  });

  it('公网地址与非私有网段不算本地', () => {
    expect(isLocalUrl('https://dashscope.aliyuncs.com/v1')).toBe(false);
    expect(isLocalUrl('http://8.8.8.8/v1')).toBe(false);
    expect(isLocalUrl('http://172.32.0.1/v1')).toBe(false);
    expect(isLocalUrl('not-a-url')).toBe(false);
  });
});
