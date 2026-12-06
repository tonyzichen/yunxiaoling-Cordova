/** @description 自定义 Cordova 插件 cordova-plugin-yunxiaoling 的 TypeScript 强类型封装。 */
import { waitForCordovaReady } from './cordovaReady';

export interface ReminderScheduleOptions {
  id: string;
  title: string;
  body: string;
  triggerAtMs: number;
  assignmentId?: string;
  vibrate?: boolean;
}

export interface CalendarExportOptions {
  title: string;
  description?: string;
  startTimeMs: number;
  endTimeMs?: number;
  location?: string;
}

function formatIcsDate(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function execPlugin<T>(
  runner: (
    plugin: NonNullable<Window['YunXiaoLingNative']>,
    ok: (v: T) => void,
    err: (m: string) => void,
  ) => void,
): Promise<T> {
  return new Promise<T>(async (resolve, reject) => {
    await waitForCordovaReady();
    const plugin = typeof window !== 'undefined' ? window.YunXiaoLingNative : undefined;
    if (!plugin) {
      reject(new Error('PLUGIN_UNAVAILABLE'));
      return;
    }
    try {
      runner(
        plugin,
        (value) => resolve(value),
        (msg) => reject(new Error(typeof msg === 'string' ? msg : '原生插件调用失败')),
      );
    } catch (e) {
      reject(e instanceof Error ? e : new Error('原生插件异常'));
    }
  });
}

const browserTimers = new Map<string, ReturnType<typeof setTimeout>>();

export async function scheduleNativeReminder(
  options: ReminderScheduleOptions,
): Promise<{ scheduled: boolean; exact: boolean }> {
  try {
    const res = await execPlugin<{ scheduled?: boolean; exact?: boolean }>((p, ok, err) =>
      p.scheduleReminder(options as unknown as Record<string, unknown>, ok, err),
    );
    return { scheduled: !!res?.scheduled, exact: res?.exact !== false };
  } catch {
    const existing = browserTimers.get(options.id);
    if (existing) clearTimeout(existing);
    const delay = options.triggerAtMs - Date.now();
    if (delay > 0 && delay < 2147483647 && typeof setTimeout !== 'undefined') {
      const handle = setTimeout(() => {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification(options.title, { body: options.body });
        }
      }, delay);
      (handle as unknown as { unref?: () => void }).unref?.();
      browserTimers.set(options.id, handle);
      return { scheduled: true, exact: true };
    }
    return { scheduled: false, exact: true };
  }
}

export async function openExactAlarmSettings(): Promise<{ opened: boolean }> {
  try {
    const res = await execPlugin<{ opened?: boolean }>((p, ok, err) => {
      if (typeof p.openExactAlarmSettings === 'function') p.openExactAlarmSettings(ok, err);
      else ok({ opened: false });
    });
    return { opened: !!res?.opened };
  } catch {
    return { opened: false };
  }
}

export async function cancelNativeReminder(id: string): Promise<void> {
  const existing = browserTimers.get(id);
  if (existing) {
    clearTimeout(existing);
    browserTimers.delete(id);
  }
  try {
    await execPlugin<void>((p, ok, err) => p.cancelReminder(id, () => ok(), err));
  } catch {
    // 浏览器环境静默完成
  }
}

export async function sendNativeTestNotification(options: {
  title: string;
  body: string;
  vibrate?: boolean;
}): Promise<{ sent: boolean; mode: 'native' | 'browser' }> {
  try {
    await execPlugin<Record<string, unknown>>((p, ok, err) =>
      p.sendTestNotification(options, ok, err),
    );
    return { sent: true, mode: 'native' };
  } catch {
    if (typeof Notification !== 'undefined') {
      if (Notification.permission === 'granted') {
        new Notification(options.title, { body: options.body });
      } else if (Notification.permission !== 'denied') {
        const perm = await Notification.requestPermission().catch(() => 'denied');
        if (perm === 'granted') new Notification(options.title, { body: options.body });
      }
    }
    if (options.vibrate && typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(140);
    }
    return { sent: true, mode: 'browser' };
  }
}

export async function addAssignmentToCalendar(
  options: CalendarExportOptions,
): Promise<{ opened: boolean; mode: 'native' | 'ics' }> {
  const start = options.startTimeMs;
  const end = options.endTimeMs || start + 30 * 60 * 1000;
  try {
    await execPlugin<Record<string, unknown>>((p, ok, err) =>
      p.addToCalendar({ ...options, endTimeMs: end }, ok, err),
    );
    return { opened: true, mode: 'native' };
  } catch {
    if (typeof document === 'undefined' || typeof Blob === 'undefined') {
      return { opened: false, mode: 'ics' };
    }
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//YunXiaoLing//Cordova//CN',
      'BEGIN:VEVENT',
      'DTSTART:' + formatIcsDate(start),
      'DTEND:' + formatIcsDate(end),
      'SUMMARY:' + options.title.replace(/\n/g, ' '),
      'DESCRIPTION:' + (options.description || '').replace(/\n/g, '\\n'),
      'LOCATION:' + (options.location || '云小铃'),
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${options.title.slice(0, 24) || 'assignment'}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return { opened: true, mode: 'ics' };
  }
}

export async function recognizeNativeSpeech(prompt = '请说出作业内容或查询问题'): Promise<string> {
  try {
    const res = await execPlugin<{ text: string }>((p, ok, err) =>
      p.startSpeechRecognition({ language: 'zh-CN', prompt }, ok, err),
    );
    return (res?.text || '').trim();
  } catch (e) {
    if (e instanceof Error && e.message !== 'PLUGIN_UNAVAILABLE') {
      throw e;
    }
    // 纯浏览器开发回退：优先尝试 Web Speech API，否则弹出输入体验窗口
    const win = typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : {};
    const SpeechRec = (win.SpeechRecognition || win.webkitSpeechRecognition) as
      | (new () => {
          lang: string;
          interimResults: boolean;
          maxAlternatives: number;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: ((ev: { error?: string }) => void) | null;
          start: () => void;
        })
      | undefined;
    if (SpeechRec) {
      return new Promise<string>((resolve, reject) => {
        try {
          const rec = new SpeechRec();
          rec.lang = 'zh-CN';
          rec.interimResults = false;
          rec.maxAlternatives = 1;
          rec.onresult = (ev) => {
            const text = ev.results?.[0]?.[0]?.transcript?.trim() || '';
            if (text) resolve(text);
            else reject(new Error('未识别到有效语音内容'));
          };
          rec.onerror = () => reject(new Error('浏览器语音识别不可用，请改用文字输入'));
          rec.start();
        } catch {
          reject(new Error('浏览器语音识别启动失败'));
        }
      });
    }
    const manual = typeof window !== 'undefined' ? window.prompt(prompt + '（浏览器模拟语音输入）：', '') : '';
    if (manual && manual.trim()) return manual.trim();
    throw new Error('语音输入已取消');
  }
}

/** Android 端语音识别由系统 RecognizerIntent 弹窗托管，此方法仅作跨平台兼容占位。 */
export async function stopNativeSpeech(): Promise<void> {
  try {
    await execPlugin<void>((p, ok, err) => p.stopSpeechRecognition(() => ok(), err));
  } catch {
    // 忽略
  }
}

export async function shareNativeText(options: {
  title: string;
  text: string;
}): Promise<{ shared: boolean; copied?: boolean }> {
  try {
    const res = await execPlugin<{ shared?: boolean; copied?: boolean }>((p, ok, err) =>
      p.shareText(options, ok, err),
    );
    return { shared: !!res?.shared, copied: res?.copied };
  } catch {
    if (typeof navigator !== 'undefined' && navigator.share) {
      await navigator.share({ title: options.title, text: options.text });
      return { shared: true };
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(options.text);
      return { shared: true, copied: true };
    }
    return { shared: false };
  }
}

export async function triggerNativeVibration(durationMs = 120): Promise<void> {
  try {
    await execPlugin<void>((p, ok, err) => p.vibrate(durationMs, () => ok(), err));
  } catch {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(durationMs);
    }
  }
}

export async function nativeHttpPostJson(options: {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs?: number;
}): Promise<{ status: number; body: string }> {
  await waitForCordovaReady();
  const plugin = typeof window !== 'undefined' ? window.YunXiaoLingNative : undefined;
  if (plugin && typeof window !== 'undefined' && window.cordova?.platformId === 'android') {
    return execPlugin<{ status: number; body: string }>((p, ok, err) =>
      p.httpPostJson(options, ok, err),
    );
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timer =
    controller && options.timeoutMs
      ? setTimeout(() => controller.abort(), options.timeoutMs)
      : undefined;
  try {
    const response = await fetch(options.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...options.headers },
      body: options.body,
      signal: controller?.signal,
    });
    const text = await response.text();
    return { status: response.status, body: text };
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error('浏览器预览不支持跨域直连大模型，请使用 Android 端体验 AI 功能');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
