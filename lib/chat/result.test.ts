import { describe, expect, it } from 'vitest';
import { extractJsonObject } from './result';

describe('extractJsonObject', () => {
  it('直接解析纯 JSON 对象', () => {
    expect(extractJsonObject('{"reply":"你好","plan":null}')).toEqual({
      reply: '你好',
      plan: null,
    });
  });

  it('剥离 Markdown 代码块包裹', () => {
    expect(extractJsonObject('```json\n{"reply":"好"}\n```')).toEqual({ reply: '好' });
  });

  it('截取前后夹杂说明文字中的 JSON 对象', () => {
    expect(extractJsonObject('这是结果：{"reply":"好"} 以上')).toEqual({ reply: '好' });
  });

  it('不是合法 JSON 时返回 null', () => {
    expect(extractJsonObject('not json at all')).toBeNull();
    expect(extractJsonObject('{ broken }')).toBeNull();
    expect(extractJsonObject('')).toBeNull();
  });
});
