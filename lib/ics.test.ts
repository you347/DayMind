import { describe, expect, it } from 'vitest';
import { exportIcs, parseIcs } from './ics';

/** 校验每个物理行都不超过 75 字节（UTF-8） */
function expectFoldedWithinLimit(ics: string): void {
  const lines = ics.split('\r\n').filter((line) => line.length > 0);
  for (const line of lines) {
    expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
  }
}

/** 按 ICS 折行规则还原逻辑行 */
function unfold(ics: string): string[] {
  const lines: string[] = [];
  for (const raw of ics.split('\r\n')) {
    if (raw.startsWith(' ')) {
      lines[lines.length - 1] += raw.slice(1);
      continue;
    }
    if (raw) lines.push(raw);
  }
  return lines;
}

const wrap = (body: string): string =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//CN', body, 'END:VCALENDAR'].join('\r\n');

describe('exportIcs', () => {
  it('输出标准头部、CRLF 与 END:VCALENDAR 结尾', () => {
    const ics = exportIcs(
      [{ id: 't1', title: '写周报', date: '2026-11-25', time: '09:30' }],
      'DayMind',
    );

    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('VERSION:2.0\r\n');
    expect(ics).toContain('PRODID:-//DayMind//CN\r\n');
    expect(ics).toContain('CALSCALE:GREGORIAN\r\n');
    expect(ics).toContain('X-WR-CALNAME:DayMind\r\n');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    // 不允许出现裸 LF
    expect(/[^\r]\n/.test(ics)).toBe(false);
    expect(ics).toContain('UID:t1@daymind\r\n');
    expect(ics).toMatch(/DTSTAMP:\d{8}T\d{6}Z\r\n/);
    expect(ics).toContain('DTSTART:20261125T093000\r\n');
  });

  it('转义反斜杠、分号、逗号与换行', () => {
    const ics = exportIcs([
      {
        id: 't1',
        title: '周会; 复盘, 收尾\\归档',
        date: '2026-11-25',
        time: '10:00',
        desc: '第一行\n第二行',
      },
    ]);

    expect(ics).toContain('SUMMARY:周会\\; 复盘\\, 收尾\\\\归档');
    expect(ics).toContain('DESCRIPTION:第一行\\n第二行');
  });

  it('DURATION 默认 30 分钟，指定时长按分钟输出', () => {
    const ics = exportIcs([
      { id: 'a', title: '默认', date: '2026-11-25', time: '08:00' },
      { id: 'b', title: '四十五分钟', date: '2026-11-25', time: '09:00', estimatedMinutes: 45 },
    ]);

    expect(ics).toContain('DURATION:PT30M');
    expect(ics).toContain('DURATION:PT45M');
  });

  it('超过 75 字节折行且不切断多字节字符', () => {
    const title = '每日复盘与明日计划'.repeat(12); // 108 个汉字，324 字节
    const ics = exportIcs([{ id: 't1', title, date: '2026-11-25', time: '21:00' }]);

    expectFoldedWithinLimit(ics);

    const summaryLine = unfold(ics).find((line) => line.startsWith('SUMMARY:'));
    expect(summaryLine).toBe(`SUMMARY:${title}`);
    // 至少存在一条续行
    expect(ics.split('\r\n').some((line) => line.startsWith(' '))).toBe(true);
  });
});

describe('parseIcs', () => {
  it('解析 CRLF 文件的基本字段', () => {
    const ics = wrap(
      [
        'BEGIN:VEVENT',
        'UID:abc-1',
        'SUMMARY:晨跑',
        'DTSTART:20261125T073000',
        'DESCRIPTION:五公里',
        'END:VEVENT',
      ].join('\r\n'),
    );

    const { events, skipped } = parseIcs(ics);
    expect(skipped).toBe(0);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      uid: 'abc-1',
      summary: '晨跑',
      date: '2026-11-25',
      time: '07:30',
      durationMinutes: 30,
      desc: '五公里',
    });
  });

  it('把空格/tab 开头的续行拼回上一行', () => {
    const ics = wrap(
      [
        'BEGIN:VEVENT',
        'SUMMARY:季度',
        '\t复盘会议',
        'DTSTART:20261125T140000',
        'END:VEVENT',
      ].join('\r\n'),
    );

    const { events } = parseIcs(ics);
    expect(events[0]?.summary).toBe('季度复盘会议');
  });

  it('DTSTART 带 TZID 参数时按字面时间读取', () => {
    const ics = wrap(
      [
        'BEGIN:VEVENT',
        'SUMMARY:跨时区会议',
        'DTSTART;TZID=America/New_York:20261125T090000',
        'END:VEVENT',
      ].join('\r\n'),
    );

    const { events } = parseIcs(ics);
    expect(events[0]?.date).toBe('2026-11-25');
    expect(events[0]?.time).toBe('09:00');
  });

  it('全天事件（仅日期）按 09:00 处理', () => {
    const ics = wrap(
      [
        'BEGIN:VEVENT',
        'SUMMARY:年假',
        'DTSTART;VALUE=DATE:20261125',
        'END:VEVENT',
      ].join('\r\n'),
    );

    const { events } = parseIcs(ics);
    expect(events[0]?.date).toBe('2026-11-25');
    expect(events[0]?.time).toBe('09:00');
  });

  it('优先用 DTEND - DTSTART 计算时长', () => {
    const ics = wrap(
      [
        'BEGIN:VEVENT',
        'SUMMARY:评审',
        'DTSTART:20261125T090000',
        'DTEND:20261125T103000',
        'DURATION:PT15M',
        'END:VEVENT',
      ].join('\r\n'),
    );

    const { events } = parseIcs(ics);
    expect(events[0]?.durationMinutes).toBe(90);
  });

  it('没有 DTEND 时用 DURATION（PT1H30M / P1D）', () => {
    const ics = wrap(
      [
        'BEGIN:VEVENT',
        'SUMMARY:深度工作',
        'DTSTART:20261125T090000',
        'DURATION:PT1H30M',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'SUMMARY:出差',
        'DTSTART:20261126T090000',
        'DURATION:P1D',
        'END:VEVENT',
      ].join('\r\n'),
    );

    const { events } = parseIcs(ics);
    expect(events.map((event) => event.durationMinutes)).toEqual([90, 1440]);
  });

  it('缺 SUMMARY 或日期不可解析的事件计入 skipped，不影响其他事件', () => {
    const ics = wrap(
      [
        'BEGIN:VEVENT',
        'DTSTART:20261125T090000',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'SUMMARY:坏日期',
        'DTSTART:20261399T090000',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'SUMMARY:正常事件',
        'DTSTART:20261125T110000',
        'END:VEVENT',
      ].join('\r\n'),
    );

    const { events, skipped } = parseIcs(ics);
    expect(skipped).toBe(2);
    expect(events).toHaveLength(1);
    expect(events[0]?.summary).toBe('正常事件');
  });

  it('取消转义 \\\\ \\; \\, \\n', () => {
    const ics = wrap(
      [
        'BEGIN:VEVENT',
        'SUMMARY:标题\\, 带逗号\\; 带分号',
        'DTSTART:20261125T090000',
        'DESCRIPTION:第一行\\n第二行\\\\反斜杠',
        'END:VEVENT',
      ].join('\r\n'),
    );

    const { events } = parseIcs(ics);
    expect(events[0]?.summary).toBe('标题, 带逗号; 带分号');
    expect(events[0]?.desc).toBe('第一行\n第二行\\反斜杠');
  });

  it('不是 ICS 文件时抛出错误', () => {
    expect(() => parseIcs('hello world')).toThrow('不是有效的 ICS 文件');
  });
});

describe('exportIcs → parseIcs 往返', () => {
  it('导出结果能被解析回等价数据', () => {
    const tasks = [
      {
        id: 'task-1',
        title: '写周报, 并同步; 待办',
        date: '2026-11-25',
        time: '09:30',
        desc: '第一段\n第二段 \\ 归档',
        estimatedMinutes: 45,
      },
      {
        id: 'task-2',
        title: '健身',
        date: '2026-11-26',
        time: '19:00',
        estimatedMinutes: 60,
      },
    ];

    const parsedBack = parseIcs(exportIcs(tasks, 'DayMind'));
    expect(parsedBack.skipped).toBe(0);
    expect(parsedBack.events).toHaveLength(tasks.length);

    const byUid = new Map(
      parsedBack.events.map((event) => [event.uid?.replace(/@daymind$/, ''), event]),
    );
    for (const task of tasks) {
      const event = byUid.get(task.id);
      expect(event).toBeDefined();
      expect(event?.summary).toBe(task.title);
      expect(event?.date).toBe(task.date);
      expect(event?.time).toBe(task.time);
      expect(event?.durationMinutes).toBe(task.estimatedMinutes);
      expect(event?.desc).toBe(task.desc ?? '');
    }
  });
});
