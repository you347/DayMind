/**
 * ICS（iCalendar）最小子集：与系统日历互通，不依赖第三方库。
 *
 * 支持（解析）：
 * - VEVENT 内的 SUMMARY / DTSTART / DTEND / DURATION / UID / DESCRIPTION
 * - DTSTART：YYYYMMDDTHHMMSS、YYYYMMDDTHHMM、YYYYMMDD（全天，时间记为 09:00），
 *   带 TZID= / VALUE=DATE 参数；末尾 Z 只按字面时间处理
 * - 时长：DTEND - DTSTART 优先，其次 DURATION（PT30M / PT1H30M / P1D），都没有按 30 分钟
 * - CRLF / LF / CR 换行，以及以空格或 tab 开头的续行（折行）
 * - 文本转义：\\ \; \, \n（\N 同样按换行处理）
 *
 * 明确不支持（遇到时按普通文本忽略，不抛错）：
 * - RRULE / EXDATE / RDATE / RECURRENCE-ID：重复事件不展开，只取主实例
 * - VTIMEZONE 与真实时区换算：TZID、UTC（Z 结尾）一律按字面时间读取
 * - VALARM（提醒）、VTODO、VJOURNAL、VFREEBUSY：只解析 VEVENT
 * - ATTENDEE / ORGANIZER / ATTACH / URL / GEO / CATEGORIES / STATUS / CLASS 等字段
 * - 参数中的引号、多值参数、ENCODING=BASE64、QUOTED-PRINTABLE
 * - 非公历日历（CALSCALE 非 GREGORIAN）、RANGE 参数、X- 扩展属性
 * - DTEND 与时区相关的不一致（例如 DTSTART 本地、DTEND 带 Z）不做换算
 */

export interface IcsTask {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  desc?: string;
  estimatedMinutes?: number;
  completed?: boolean;
}

export interface ParsedIcsEvent {
  uid?: string;
  summary: string;
  date: string;
  time: string;
  durationMinutes: number;
  desc: string;
}

export interface ParseIcsResult {
  events: ParsedIcsEvent[];
  skipped: number;
}

/** RFC 5545 规定单行不超过 75 个八位组（不含换行） */
const MAX_LINE_BYTES = 75;
const CRLF = '\r\n';
const DEFAULT_DURATION_MINUTES = 30;
const ALL_DAY_TIME = '09:00';

// ───────────────────────────── 导出 ─────────────────────────────

/** 按 UTF-8 编码后的字节数计长（for...of 按码点迭代，不会切断代理对） */
function utf8Bytes(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  if (code < 0x10000) return 3;
  return 4;
}

/** 超过 75 字节折行，续行以一个空格开头（空格计入 75 字节） */
function foldLine(line: string): string[] {
  const segments: string[] = [];
  let current = '';
  let bytes = 0;

  for (const char of line) {
    const size = utf8Bytes(char);
    if (bytes + size > MAX_LINE_BYTES) {
      segments.push(current);
      // 续行以空格开头，因此首字符可用预算为 74 字节
      current = ` ${char}`;
      bytes = 1 + size;
      continue;
    }
    current += char;
    bytes += size;
  }
  segments.push(current);
  return segments;
}

/** 文本转义：反斜杠必须先处理，避免把后续插入的转义符二次转义 */
function escapeText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/** DTSTAMP 用 UTC：YYYYMMDDTHHMMSSZ */
function toUtcStamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/** DTSTART 用本地时间：YYYYMMDDTHHMMSS（不带 Z） */
function toLocalStamp(dateKey: string, timeKey: string): string {
  const date = dateKey.replace(/-/g, '');
  const time = timeKey.replace(/:/g, '');
  return `${date}T${time}00`;
}

/**
 * 导出为 ICS 文本：CRLF 换行、75 字节折行、以 END:VCALENDAR 收尾。
 */
export function exportIcs(tasks: IcsTask[], calendarName?: string): string {
  const dtstamp = toUtcStamp(new Date());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DayMind//CN',
    'CALSCALE:GREGORIAN',
  ];

  if (calendarName && calendarName.trim()) {
    lines.push(`X-WR-CALNAME:${escapeText(calendarName.trim())}`);
  }

  for (const task of tasks) {
    const minutes =
      task.estimatedMinutes && task.estimatedMinutes > 0
        ? task.estimatedMinutes
        : DEFAULT_DURATION_MINUTES;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeText(task.id)}@daymind`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`DTSTART:${toLocalStamp(task.date, task.time)}`);
    lines.push(`DURATION:PT${minutes}M`);
    lines.push(`SUMMARY:${escapeText(task.title)}`);
    if (task.desc) {
      lines.push(`DESCRIPTION:${escapeText(task.desc)}`);
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');

  const folded = lines.flatMap(foldLine);
  return `${folded.join(CRLF)}${CRLF}`;
}

// ───────────────────────────── 解析 ─────────────────────────────

/** 校验真实存在的日期（挡住 20260231 这类会被 Date 滚动的值） */
function isRealDateKey(value: string): boolean {
  const [year, month, day] = value.split('-').map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
  );
}

interface Stamp {
  date: string;
  time: string;
}

/** 解析 DTSTART / DTEND 的值；无法解析返回 null */
function parseStamp(raw: string): Stamp | null {
  const value = raw.trim().replace(/Z$/i, '');
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?$/.exec(value);
  if (!match) return null;

  const [, year, month, day, hour, minute] = match;
  const date = `${year}-${month}-${day}`;
  if (!isRealDateKey(date)) return null;

  if (hour === undefined || minute === undefined) {
    return { date, time: ALL_DAY_TIME };
  }

  const h = Number(hour);
  const m = Number(minute);
  if (h > 23 || m > 59) return null;

  return { date, time: `${hour}:${minute}` };
}

function stampToUtcMillis(stamp: Stamp): number {
  const [year, month, day] = stamp.date.split('-').map(Number);
  const [hour, minute] = stamp.time.split(':').map(Number);
  return Date.UTC(year, month - 1, day, hour, minute);
}

/** DURATION：P[nW][nD][T[nH][nM][nS]] */
function parseDurationMinutes(raw: string): number | null {
  const match = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(
    raw.trim(),
  );
  if (!match) return null;

  const [, weeks, days, hours, minutes, seconds] = match;
  if (!weeks && !days && !hours && !minutes && !seconds) return null;

  const total =
    Number(weeks ?? 0) * 7 * 24 * 60 +
    Number(days ?? 0) * 24 * 60 +
    Number(hours ?? 0) * 60 +
    Number(minutes ?? 0) +
    Math.round(Number(seconds ?? 0) / 60);

  return total > 0 ? total : null;
}

/** 取消转义：\\ \; \, \n（\N 等价于换行） */
function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_match, char: string) =>
    char === 'n' || char === 'N' ? '\n' : char,
  );
}

/** 把折行拼回逻辑行：CRLF / LF / CR 都算换行 */
function unfoldLines(text: string): string[] {
  const logical: string[] = [];

  for (const raw of text.split(/\r\n|\n|\r/)) {
    if (!raw) continue;
    if ((raw.startsWith(' ') || raw.startsWith('\t')) && logical.length > 0) {
      logical[logical.length - 1] += raw.slice(1);
      continue;
    }
    logical.push(raw);
  }

  return logical;
}

/** 拆成 name / value；name 取第一个分号之前并转大写 */
function splitProperty(line: string): { name: string; value: string } | null {
  const colon = line.indexOf(':');
  if (colon <= 0) return null;

  const left = line.slice(0, colon);
  const name = left.split(';')[0]?.trim().toUpperCase();
  if (!name) return null;

  return { name, value: line.slice(colon + 1) };
}

interface DraftEvent {
  uid?: string;
  summary?: string;
  start?: Stamp;
  end?: Stamp;
  durationMinutes?: number;
  desc: string;
}

function createDraft(): DraftEvent {
  return { desc: '' };
}

/** 把草稿收敛成事件；缺标题或日期不可用时返回 null */
function finalizeDraft(draft: DraftEvent): ParsedIcsEvent | null {
  const summary = draft.summary?.trim();
  if (!summary || !draft.start) return null;

  let durationMinutes: number | null = null;
  if (draft.end) {
    const diff = Math.round(
      (stampToUtcMillis(draft.end) - stampToUtcMillis(draft.start)) / 60_000,
    );
    if (diff > 0) durationMinutes = diff;
  }
  if (durationMinutes === null && draft.durationMinutes) {
    durationMinutes = draft.durationMinutes;
  }

  return {
    uid: draft.uid?.trim() || undefined,
    summary,
    date: draft.start.date,
    time: draft.start.time,
    durationMinutes: durationMinutes ?? DEFAULT_DURATION_MINUTES,
    desc: draft.desc,
  };
}

/**
 * 解析 ICS 文本。单个事件缺 SUMMARY 或日期不可解析时只计入 skipped，
 * 整批仍返回；没有 BEGIN:VCALENDAR 才抛错（由路由映射成 ICS_PARSE_FAILED）。
 */
export function parseIcs(text: string): ParseIcsResult {
  if (!/BEGIN:VCALENDAR/i.test(text)) {
    throw new Error('不是有效的 ICS 文件');
  }

  const events: ParsedIcsEvent[] = [];
  const stack: string[] = [];
  let draft: DraftEvent | null = null;
  let skipped = 0;

  for (const line of unfoldLines(text)) {
    const property = splitProperty(line);
    if (!property) continue;

    const { name, value } = property;

    if (name === 'BEGIN') {
      const component = value.trim().toUpperCase();
      stack.push(component);
      if (component === 'VEVENT') draft = createDraft();
      continue;
    }

    if (name === 'END') {
      const component = value.trim().toUpperCase();
      const index = stack.lastIndexOf(component);
      if (index >= 0) stack.length = index;
      if (component === 'VEVENT') {
        if (draft) {
          const event = finalizeDraft(draft);
          if (event) events.push(event);
          else skipped += 1;
        }
        draft = null;
      }
      continue;
    }

    // 只认 VEVENT 自身的属性；VALARM 等子组件里的同名属性忽略
    if (!draft || stack[stack.length - 1] !== 'VEVENT') continue;

    switch (name) {
      case 'SUMMARY':
        draft.summary = unescapeText(value);
        break;
      case 'DESCRIPTION':
        draft.desc = unescapeText(value);
        break;
      case 'UID':
        draft.uid = unescapeText(value);
        break;
      case 'DTSTART': {
        // 解析不了就保持 undefined，finalize 时整条事件计入 skipped
        draft.start = parseStamp(value) ?? undefined;
        break;
      }
      case 'DTEND': {
        const stamp = parseStamp(value);
        draft.end = stamp ?? undefined;
        break;
      }
      case 'DURATION': {
        const minutes = parseDurationMinutes(value);
        draft.durationMinutes = minutes ?? undefined;
        break;
      }
      default:
        break;
    }
  }

  return { events, skipped };
}
