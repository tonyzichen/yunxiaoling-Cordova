/** @description 处理北京时间展示、旧时间格式和选择器转换。 */
/** 截止时间统一按北京时间显示，不受设备时区影响。 */
export function stamp(value: string | null | undefined): string {
  if (!value) return '截止待确认';
  const raw = new Date(value).getTime();
  if (!Number.isFinite(raw)) return '截止待确认';
  const date = new Date(raw + 8 * 3600000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

const dateTime = '\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(?::\\d{2}(?:\\.\\d+)?)?';
const offset = '(?:Z|[+-]\\d{2}:\\d{2})';

/** 仅格式化文本中带时区的机器生成时间。 */
export function formatMessageTimes(value: string): string {
  return value.replace(new RegExp(`\\b${dateTime}${offset}(?![0-9:])`, 'g'), (match) =>
    Number.isFinite(Date.parse(match)) ? stamp(match) : match,
  );
}

/** 只转换表单或补录来源中生成的截止时间字段。 */
export function formatRecordedSource(value: string, sourceType?: string): string {
  if (sourceType !== 'FORM' && sourceType !== 'BACKFILL') return value;
  // 只转换生成的末尾字段，避免改动作业描述中的原始时间。
  return value.replace(
    /(^|\n)截止时间(?:（UTC）)?：(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})| \d{2}:\d{2}:\d{2}))(?=\n提交方式：[^\n]*$)/,
    (match, line: string, value: string) => {
      const time = value.includes('T') ? value : value.replace(' ', 'T') + 'Z';
      return Number.isFinite(Date.parse(time)) ? line + '截止时间：' + stamp(time) : match;
    },
  );
}

/** 兼容没有时区偏移的旧版北京时间提醒。 */
export function formatDeadlineReminder(value: string): string {
  // 旧提醒使用不含时区偏移的北京时间。
  return value.replace(new RegExp(`^截止 (${dateTime})(?=（北京时间）)`), (match, time: string) =>
    Number.isFinite(Date.parse(time + '+08:00')) ? '截止 ' + stamp(time + '+08:00') : match,
  );
}
/** 返回给定时间对应的北京时间日期。 */
export function dateKey(value: number | string): string {
  const date = new Date(new Date(value).getTime() + 8 * 3600000);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}
/** 返回设备本地时区的日期。 */
export function localDayKey(value: number): string {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
/** Wot 原生选择器使用设备本地日历字段，需转换以显示北京时间。 */
export function toPickerTimestamp(value: number): number {
  const date = new Date(value + 8 * 3600000);
  return new Date(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
  ).getTime();
}
/** 将选择器的本地日历字段转换为 UTC 时间字符串。 */
export function fromPickerTimestamp(value: number): string {
  const date = new Date(value);
  return new Date(
    Date.UTC(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      date.getHours() - 8,
      date.getMinutes(),
      date.getSeconds(),
    ),
  ).toISOString();
}

/** 使用基准时间判断是否显示“今天”。 */
export function deadlineLabel(value: string | null | undefined, asOf?: string): string {
  const full = stamp(value);
  const today = dateKey(asOf || Date.now());
  return full.startsWith(today) ? '今天 ' + full.slice(-5) : full;
}
