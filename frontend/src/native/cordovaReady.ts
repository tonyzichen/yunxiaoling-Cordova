/** @description Cordova deviceready 生命周期管理与平台检测。 */

declare global {
  interface Window {
    cordova?: {
      platformId?: string;
      version?: string;
    };
    sqlitePlugin?: {
      openDatabase: (
        options: { name: string; location: string },
        success?: (db: CordovaSQLiteDatabase) => void,
        error?: (err: unknown) => void,
      ) => CordovaSQLiteDatabase;
    };
    device?: {
      cordova?: string;
      model?: string;
      platform?: string;
      uuid?: string;
      version?: string;
      manufacturer?: string;
      isVirtual?: boolean;
    };
    Connection?: {
      NONE: string;
      UNKNOWN: string;
      WIFI: string;
      CELL_4G?: string;
      CELL_5G?: string;
    };
    YunXiaoLingNative?: {
      scheduleReminder: (
        opts: Record<string, unknown>,
        ok: (res: Record<string, unknown>) => void,
        err: (msg: string) => void,
      ) => void;
      cancelReminder: (id: string, ok: () => void, err: (msg: string) => void) => void;
      sendTestNotification: (
        opts: Record<string, unknown>,
        ok: (res: Record<string, unknown>) => void,
        err: (msg: string) => void,
      ) => void;
      addToCalendar: (
        opts: Record<string, unknown>,
        ok: (res: Record<string, unknown>) => void,
        err: (msg: string) => void,
      ) => void;
      startSpeechRecognition: (
        opts: Record<string, unknown>,
        ok: (res: { text: string }) => void,
        err: (msg: string) => void,
      ) => void;
      stopSpeechRecognition: (ok: () => void, err: (msg: string) => void) => void;
      shareText: (
        opts: Record<string, unknown>,
        ok: (res: Record<string, unknown>) => void,
        err: (msg: string) => void,
      ) => void;
      vibrate: (durationMs: number, ok: () => void, err: (msg: string) => void) => void;
      httpPostJson: (
        opts: Record<string, unknown>,
        ok: (res: { status: number; body: string }) => void,
        err: (msg: string) => void,
      ) => void;
      openExactAlarmSettings?: (
        ok: (res: { opened?: boolean }) => void,
        err: (msg: string) => void,
      ) => void;
    };
  }

  interface Navigator {
    camera?: {
      getPicture: (
        ok: (imageData: string) => void,
        err: (msg: string) => void,
        options?: Record<string, unknown>,
      ) => void;
      DestinationType?: { DATA_URL: number; FILE_URI: number };
      PictureSourceType?: { PHOTOLIBRARY: number; CAMERA: number };
      EncodingType?: { JPEG: number; PNG: number };
    };
    connection?: {
      type: string;
    };
  }
}

export interface CordovaSQLiteResultSet {
  rows: {
    length: number;
    item: (index: number) => Record<string, unknown>;
  };
  rowsAffected: number;
  insertId?: number;
}

export interface CordovaSQLiteTransaction {
  executeSql: (
    sql: string,
    params?: unknown[],
    success?: (tx: CordovaSQLiteTransaction, res: CordovaSQLiteResultSet) => void,
    error?: (tx: CordovaSQLiteTransaction, err: unknown) => boolean | void,
  ) => void;
}

export interface CordovaSQLiteDatabase {
  transaction: (
    fn: (tx: CordovaSQLiteTransaction) => void,
    error?: (err: unknown) => void,
    success?: () => void,
  ) => void;
  executeSql?: (
    sql: string,
    params?: unknown[],
    success?: (res: CordovaSQLiteResultSet) => void,
    error?: (err: unknown) => void,
  ) => void;
}

let readyPromise: Promise<boolean> | undefined;
let cordovaReadyFlag = false;

export function isCordovaRuntime(): boolean {
  return typeof window !== 'undefined' && !!window.cordova;
}

export function getCordovaPlatform(): 'android' | 'ios' | 'browser' | 'web' {
  if (typeof window === 'undefined' || !window.cordova) return 'web';
  const id = (window.cordova.platformId || '').toLowerCase();
  if (id === 'android') return 'android';
  if (id === 'ios') return 'ios';
  if (id === 'browser') return 'browser';
  return 'web';
}

/** 等待 Cordova deviceready 事件；在纯浏览器开发模式下快速放行。 */
export function waitForCordovaReady(timeoutMs = 1500): Promise<boolean> {
  if (cordovaReadyFlag) return Promise.resolve(true);
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return Promise.resolve(false);
  }
  if (!readyPromise) {
    readyPromise = new Promise<boolean>((resolve) => {
      if (!window.cordova) {
        resolve(false);
        return;
      }
      let settled = false;
      const done = (ready: boolean) => {
        if (settled) return;
        settled = true;
        cordovaReadyFlag = ready;
        resolve(ready);
      };
      document.addEventListener('deviceready', () => done(true), { once: true });
      setTimeout(() => done(!!window.cordova), timeoutMs);
    });
  }
  return readyPromise;
}
