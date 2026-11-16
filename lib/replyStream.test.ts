import { describe, expect, it } from 'vitest';
import { extractReplyFromJson } from './replyStream';

describe('extractReplyFromJson', () => {
  it('从完整 JSON 中提取 reply', () => {
    const raw = '{"reply":"今晚放松一下。","plan":null,"meta":null}';
    expect(extractReplyFromJson(raw)).toBe('今晚放松一下。');
  });

  it('reply 未闭合时返回已到达的部分', () => {
    expect(extractReplyFromJson('{"reply":"今晚放')).toBe('今晚放');
    expect(extractReplyFromJson('{"reply":"今晚放松一下。')).toBe('今晚放松一下。');
  });

  it('reply 键尚未出现时返回空字符串', () => {
    expect(extractReplyFromJson('')).toBe('');
    expect(extractReplyFromJson('{')).toBe('');
    expect(extractReplyFromJson('{"plan":[]}')).toBe('');
    expect(extractReplyFromJson('{"rep')).toBe('');
  });

  it('跨 chunk 逐段提取时结果单调增长且终值正确', () => {
    const full = '{"reply":"好的，晚上有喝牛奶和看书。","plan":[{"time":"20:30"}]}';
    let acc = '';
    let previous = '';
    for (const char of full) {
      acc += char;
      const text = extractReplyFromJson(acc);
      expect(text.length).toBeGreaterThanOrEqual(previous.length);
      previous = text;
    }
    expect(previous).toBe('好的，晚上有喝牛奶和看书。');
  });

  it('解码常见转义序列', () => {
    expect(extractReplyFromJson('{"reply":"行一\\n行二"}')).toBe('行一\n行二');
    expect(extractReplyFromJson('{"reply":"引号\\"内"}')).toBe('引号"内');
    expect(extractReplyFromJson('{"reply":"斜杠\\\\x"}')).toBe('斜杠\\x');
  });

  it('容忍流中截断的转义序列', () => {
    expect(extractReplyFromJson('{"reply":"换行\\')).toBe('换行');
    expect(extractReplyFromJson('{"reply":"字符\\u4f')).toBe('字符');
    // 补全后继续单调增长
    expect(extractReplyFromJson('{"reply":"字符\\u4f6')).toBe('字符');
    expect(extractReplyFromJson('{"reply":"字符\\u4f60')).toBe('字符你');
  });

  it('解码 unicode 转义', () => {
    expect(extractReplyFromJson('{"reply":"\\u4f60\\u597d"}')).toBe('你好');
  });

  it('reply 值不是字符串时返回空字符串', () => {
    expect(extractReplyFromJson('{"reply":null}')).toBe('');
    expect(extractReplyFromJson('{"reply":123}')).toBe('');
  });

  it('忽略 JSON 前的杂散字符', () => {
    expect(extractReplyFromJson('前缀 {"reply":"好"}')).toBe('好');
  });
});
