import { describe, expect, it } from 'vitest';
import { normalizeAiUrl } from './env';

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
