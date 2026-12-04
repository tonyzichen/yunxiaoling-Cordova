const landingPage = 'pages/course/join';
const storageKey = 'yxl.shareLanding';
const ttl = 10 * 60 * 1000;
const owns = (object: object, key: PropertyKey) =>
  Object.prototype.hasOwnProperty.call(object, key);

const formats = {
  code: /^[0-9]{6}$/,
  scene: /^[A-Za-z0-9_-]{1,32}$/,
  token: /^[A-Za-z0-9_-]{43}$/,
  shareId: /^[A-Za-z0-9_-]{43}$/,
  reminderAssignment: /^[1-9][0-9]{0,18}$/,
};
type Kind = keyof typeof formats;
const shareKeys = ['code', 'scene', 'token', 'shareId'] as const;
export interface LandingIntent {
  kind: Kind;
  value: string;
}

function valid(kind: Kind, value: unknown): value is string {
  return typeof value === 'string' && formats[kind].test(value);
}

export function decodeLanding(query: Record<string, unknown> = {}): LandingIntent | undefined {
  const keys = shareKeys.filter((key) => owns(query, key));
  if (!keys.length) return;
  const kind = keys[0];
  const message = kind === 'scene' ? '课程码无法识别' : '分享链接无法识别';
  if (keys.length !== 1 || typeof query[kind] !== 'string') throw new Error(message);
  let value: string;
  try {
    value = decodeURIComponent(query[kind]);
  } catch {
    throw new Error(message);
  }
  if (!valid(kind, value)) throw new Error(message);
  return { kind, value };
}

export function scanLanding(path: string | undefined): LandingIntent {
  if (!path) throw new Error('请扫描云小铃课程码');
  const match = /^\/?pages\/course\/join\?scene=([^?&#=]+)$/.exec(path);
  if (!match) throw new Error('课程码无法识别');
  return decodeLanding({ scene: match[1] })!;
}

export function sameLanding(a?: LandingIntent, b?: LandingIntent) {
  return a?.kind === b?.kind && a?.value === b?.value;
}

export function landingUrl(intent: LandingIntent) {
  if (intent.kind === 'reminderAssignment')
    return '/pages/assignment/detail?id=' + intent.value + '&fromReminder=1';
  return `/${landingPage}?${intent.kind}=${encodeURIComponent(intent.value)}`;
}

export function reminderLanding(id: string): LandingIntent | undefined {
  return valid('reminderAssignment', id) ? { kind: 'reminderAssignment', value: id } : undefined;
}

type StoredLanding = { intent: LandingIntent; expires: number };
let memory: StoredLanding | undefined;

export function keepLanding(intent: LandingIntent) {
  memory = { intent, expires: Date.now() + ttl };
  try {
    uni.setStorageSync(storageKey, memory);
  } catch {
    // 登录后仍可从当前进程恢复所请求的页面。
  }
}

export function pendingLanding(): LandingIntent | undefined {
  let stored = memory;
  try {
    stored ||= uni.getStorageSync(storageKey) || undefined;
  } catch {
    // 个别设备可能暂时无法读写本地存储。
  }
  if (!stored) return;
  const intent = stored.intent;
  if (
    intent &&
    owns(formats, intent.kind) &&
    valid(intent.kind, intent.value) &&
    typeof stored.expires === 'number' &&
    stored.expires > Date.now()
  )
    return intent;
  clearLanding();
}

export function clearLanding(intent?: LandingIntent) {
  if (intent && !sameLanding(intent, pendingLanding())) return;
  memory = undefined;
  try {
    uni.removeStorageSync(storageKey);
  } catch {
    // 本地记录还有独立的过期时间。
  }
}

let foreground: { query: Record<string, unknown>; expires: number } | undefined;

/** App.onShow 补充已在页面栈中的分享落地页收到的前台参数。 */
export function captureLanding(options?: { path?: string; query?: Record<string, unknown> }) {
  if (
    options?.path?.replace(/^\//, '') === landingPage &&
    options.query &&
    Object.keys(options.query).length
  )
    foreground = { query: options.query, expires: Date.now() + 5000 };
}

export function takeForegroundLanding() {
  const current = foreground;
  foreground = undefined;
  if (current && current.expires > Date.now()) return decodeLanding(current.query);
}
