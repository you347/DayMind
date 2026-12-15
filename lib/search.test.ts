import { describe, expect, it } from 'vitest';
import { buildSnippet, normalizeSearchQuery } from './search';

describe('normalizeSearchQuery', () => {
  it('裁掉首尾空白并压缩连续空白', () => {
    expect(normalizeSearchQuery('  周报   复盘 \n')).toBe('周报 复盘');
  });

  it('把 LIKE 通配符替换掉，避免被当作匹配所有字符', () => {
    expect(normalizeSearchQuery('100%_完成')).toBe('100 完成');
    expect(normalizeSearchQuery('%%%')).toBe('');
  });

  it('保留普通标点与中英文混排', () => {
    expect(normalizeSearchQuery('Q3-复盘（draft）')).toBe('Q3-复盘（draft）');
  });
});

describe('buildSnippet', () => {
  const longText = '今天上午和客户过了新版需求，对方希望首屏更快一些。下午整理了复盘材料，明天继续跟进报价。';
  // 前后各 40 个字的填充，保证命中位置离两端都超过截取半径
  const padded = `${'甲'.repeat(40)}复盘材料${'乙'.repeat(40)}`;

  it('命中在正文中间时，截取命中位置前后各 28 个字并加省略号', () => {
    expect(buildSnippet(padded, '复盘材料')).toBe(
      `…${'甲'.repeat(28)}复盘材料${'乙'.repeat(28)}…`,
    );
  });

  it('截取半径可以通过参数调整', () => {
    expect(buildSnippet(padded, '复盘材料', 3)).toBe('…甲甲甲复盘材料乙乙乙…');
  });

  it('命中靠近开头时，开头不加省略号', () => {
    // 从开头截到命中词之后 28 个字为止
    expect(buildSnippet(longText, '新版需求')).toBe(
      '今天上午和客户过了新版需求，对方希望首屏更快一些。下午整理了复盘材料，明天继续跟进…',
    );
  });

  it('命中靠近结尾时，结尾不加省略号', () => {
    expect(buildSnippet(longText, '报价')).toBe('…，对方希望首屏更快一些。下午整理了复盘材料，明天继续跟进报价。');
  });

  it('正文比两段截取长度还短时，返回整段正文', () => {
    expect(buildSnippet('今天读完了一章', '一章')).toBe('今天读完了一章');
  });

  it('把换行与连续空白压成单个空格', () => {
    const snippet = buildSnippet('第一行。\n\n   第二行提到了跑步，\t第三行收尾。', '跑步');

    expect(snippet).not.toMatch(/[\n\t]/);
    expect(snippet).toContain('第一行。 第二行提到了跑步， 第三行收尾。');
  });

  it('英文不区分大小写定位命中', () => {
    const snippet = buildSnippet('Discuss the Roadmap with the team tomorrow', 'roadmap');

    expect(snippet.startsWith('…')).toBe(false);
    expect(snippet.startsWith('Discuss the Roadmap')).toBe(true);
  });

  it('找不到命中时返回正文开头，而不是空串', () => {
    // 短正文原样返回；长正文截取开头 56 个字，开头不加省略号
    expect(buildSnippet(longText, '不存在的词')).toBe(longText);
    expect(buildSnippet(padded, '不存在的词')).toBe(`${padded.slice(0, 56)}…`);
  });

  it('空正文返回空串', () => {
    expect(buildSnippet('   \n ', '词')).toBe('');
  });
});
