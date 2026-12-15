/**
 * 全局搜索的纯函数：关键词规整与命中片段截取。
 * 不依赖数据库，接口层（app/api/search）与单元测试共用。
 */

/** SQLite 的 LIKE 会把 % 和 _ 当作通配符；Prisma 的 contains 在 SQLite 上不会替我们转义 */
const LIKE_WILDCARDS = /[%_]/g;

/**
 * 规整搜索关键词：去掉 LIKE 通配符、压缩连续空白并裁掉首尾空白。
 * 返回空串表示没有可用来匹配的内容。
 */
export function normalizeSearchQuery(raw: string): string {
  return raw.replace(LIKE_WILDCARDS, ' ').replace(/\s+/g, ' ').trim();
}

/** 命中位置前后各保留的字符数 */
const SNIPPET_RADIUS = 28;

/**
 * 从正文里截取第一处命中附近的一段文字，作为搜索结果的摘要。
 * 正文里的换行与连续空白会被压成单个空格；找不到命中时返回正文开头。
 */
export function buildSnippet(content: string, query: string, radius = SNIPPET_RADIUS): string {
  const text = content.replace(/\s+/g, ' ').trim();
  if (!text) return '';

  const needle = normalizeSearchQuery(query).toLowerCase();
  const hit = needle ? text.toLowerCase().indexOf(needle) : -1;
  const start = Math.max(0, hit < 0 ? 0 : hit - radius);
  const end = Math.min(text.length, hit < 0 ? radius * 2 : hit + needle.length + radius);

  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}
