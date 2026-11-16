/**
 * 流式输出时从模型产生的（可能不完整的）JSON 文本中增量提取 reply 字段。
 *
 * 模型输出形如 {"reply":"...","plan":[...]}，SSE 逐 token 到达。
 * 每次拿到累计 raw 后重新扫描即可（reply 很短，无需跨 chunk 维护状态机）：
 * - reply 字符串已闭合 -> 返回完整解码文本
 * - 仍在字符串中途   -> 返回已到达部分（解码时容忍截断的转义序列）
 * - 还没出现 reply 键 -> 返回空字符串
 */
export function extractReplyFromJson(raw: string): string {
  const start = raw.indexOf('{');
  if (start === -1) return '';

  const keyIndex = raw.indexOf('"reply"', start);
  if (keyIndex === -1) return '';

  let cursor = keyIndex + '"reply"'.length;
  while (cursor < raw.length && /\s/.test(raw[cursor])) cursor += 1;
  if (raw[cursor] !== ':') return '';
  cursor += 1;
  while (cursor < raw.length && /\s/.test(raw[cursor])) cursor += 1;
  if (raw[cursor] !== '"') return '';
  cursor += 1;

  let out = '';
  while (cursor < raw.length) {
    const char = raw[cursor];
    if (char === '"') return out; // 闭合引号，reply 完整
    if (char === '\\') {
      const next = raw[cursor + 1];
      if (next === undefined) return out; // 转义序列被截断
      cursor += 2;
      switch (next) {
        case 'n': out += '\n'; break;
        case 't': out += '\t'; break;
        case 'r': out += '\r'; break;
        case '"': out += '"'; break;
        case '\\': out += '\\'; break;
        case '/': out += '/'; break;
        case 'b': out += '\b'; break;
        case 'f': out += '\f'; break;
        case 'u': {
          const hex = raw.slice(cursor, cursor + 4);
          if (/^[0-9a-fA-F]{4}$/.test(hex)) {
            out += String.fromCharCode(parseInt(hex, 16));
            cursor += 4;
          } else if (cursor + 4 > raw.length) {
            // \u 序列还没接收完：不输出，等下一个 chunk 补全后再解码
            return out;
          } else {
            // 真正非法的 \u 序列：保留原样
            out += `\\u${hex}`;
            cursor += hex.length;
          }
          break;
        }
        default: out += next; break;
      }
      continue;
    }
    out += char;
    cursor += 1;
  }
  return out;
}
