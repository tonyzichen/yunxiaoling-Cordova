/** @description 双端同构 SQLite 引擎：Android 走 cordova-sqlite-storage，Browser 走 sql.js + IndexedDB 持久化。 */
import { waitForCordovaReady, type CordovaSQLiteDatabase } from '../native/cordovaReady';
import { SCHEMA_STATEMENTS } from './schema';

export type SqlParam = string | number | null;
export type SqlRow = Record<string, unknown>;

export interface SqlDriver {
  engine: 'cordova-sqlite' | 'sql.js';
  query: <T = SqlRow>(sql: string, params?: SqlParam[]) => Promise<T[]>;
  run: (sql: string, params?: SqlParam[]) => Promise<{ rowsAffected: number }>;
  execBatch: (statements: string[]) => Promise<void>;
}

const IDB_NAME = 'yunxiaoling_sqlite_store';
const IDB_STORE = 'db_blobs';
const IDB_KEY = 'yunxiaoling.db';
const LS_FALLBACK_KEY = 'yxl.sqlite.b64';

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function loadPersistedBytes(): Promise<Uint8Array | null> {
  const idb = await openIdb();
  if (idb) {
    const bytes = await new Promise<Uint8Array | null>((resolve) => {
      try {
        const tx = idb.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
        req.onsuccess = () => {
          const val = req.result;
          if (val instanceof Uint8Array) resolve(val);
          else if (val instanceof ArrayBuffer) resolve(new Uint8Array(val));
          else resolve(null);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (bytes) return bytes;
  }
  if (typeof localStorage !== 'undefined') {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (raw) {
      try {
        return base64ToUint8(raw);
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function savePersistedBytes(bytes: Uint8Array): Promise<void> {
  const idb = await openIdb();
  if (idb) {
    await new Promise<void>((resolve) => {
      try {
        const tx = idb.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  if (typeof localStorage !== 'undefined' && bytes.byteLength < 2_500_000) {
    try {
      localStorage.setItem(LS_FALLBACK_KEY, uint8ToBase64(bytes));
    } catch {
      // 忽略超出配额，IndexedDB 已持久保存
    }
  }
}

function createCordovaDriver(db: CordovaSQLiteDatabase): SqlDriver {
  const execute = (sql: string, params: SqlParam[] = []) =>
    new Promise<{ rows: SqlRow[]; rowsAffected: number }>((resolve, reject) => {
      db.transaction(
        (tx) => {
          tx.executeSql(
            sql,
            params,
            (_tx, res) => {
              const rows: SqlRow[] = [];
              for (let i = 0; i < res.rows.length; i++) {
                rows.push({ ...res.rows.item(i) });
              }
              resolve({ rows, rowsAffected: res.rowsAffected || 0 });
            },
            (_tx, err) => {
              reject(err instanceof Error ? err : new Error(String(err)));
              return false;
            },
          );
        },
        (err) => reject(err instanceof Error ? err : new Error(String(err))),
      );
    });

  return {
    engine: 'cordova-sqlite',
    async query<T = SqlRow>(sql: string, params: SqlParam[] = []): Promise<T[]> {
      const { rows } = await execute(sql, params);
      return rows as T[];
    },
    async run(sql: string, params: SqlParam[] = []) {
      const { rowsAffected } = await execute(sql, params);
      return { rowsAffected };
    },
    async execBatch(statements: string[]) {
      for (const stmt of statements) {
        await execute(stmt);
      }
    },
  };
}

async function createSqlJsDriver(persist = true): Promise<SqlDriver> {
  const mod = await import('sql.js');
  const initSqlJs = mod.default || (mod as unknown as (cfg?: Record<string, unknown>) => Promise<unknown>);
  const SQL = (await initSqlJs(
    typeof window !== 'undefined'
      ? { locateFile: (file: string) => `./static/wasm/${file}` }
      : undefined,
  )) as {
    Database: new (data?: Uint8Array) => {
      exec: (sql: string) => void;
      prepare: (sql: string) => {
        bind: (params: SqlParam[]) => void;
        step: () => boolean;
        getAsObject: () => SqlRow;
        free: () => void;
      };
      run: (sql: string, params?: SqlParam[]) => void;
      getRowsModified: () => number;
      export: () => Uint8Array;
    };
  };

  const saved = persist ? await loadPersistedBytes() : null;
  const db = saved ? new SQL.Database(saved) : new SQL.Database();

  let flushChain = Promise.resolve();
  const schedulePersist = () => {
    if (!persist) return Promise.resolve();
    const snapshot = db.export();
    flushChain = flushChain.then(() => savePersistedBytes(snapshot));
    return flushChain;
  };

  return {
    engine: 'sql.js',
    async query<T = SqlRow>(sql: string, params: SqlParam[] = []): Promise<T[]> {
      const stmt = db.prepare(sql);
      try {
        if (params.length) stmt.bind(params);
        const rows: T[] = [];
        while (stmt.step()) {
          rows.push(stmt.getAsObject() as T);
        }
        return rows;
      } finally {
        stmt.free();
      }
    },
    async run(sql: string, params: SqlParam[] = []) {
      db.run(sql, params);
      const rowsAffected = db.getRowsModified();
      await schedulePersist();
      return { rowsAffected };
    },
    async execBatch(statements: string[]) {
      for (const s of statements) {
        db.exec(s);
      }
      await schedulePersist();
    },
  };
}

let driverPromise: Promise<SqlDriver> | undefined;
let activeDriver: SqlDriver | undefined;

/** 允许单元测试注入内存版 SQLite 驱动。 */
export function setCustomSqlDriverForTest(driver: SqlDriver | undefined) {
  activeDriver = driver;
  driverPromise = driver ? Promise.resolve(driver) : undefined;
}

export async function getDb(): Promise<SqlDriver> {
  if (activeDriver) return activeDriver;
  if (!driverPromise) {
    driverPromise = (async () => {
      await waitForCordovaReady();
      let driver: SqlDriver;
      if (typeof window !== 'undefined' && window.sqlitePlugin) {
        const nativeDb = await new Promise<CordovaSQLiteDatabase>((resolve, reject) => {
          try {
            const handle = window.sqlitePlugin!.openDatabase(
              { name: 'yunxiaoling.db', location: 'default' },
              (db) => resolve(db || handle),
              (err) => reject(err),
            );
            if (handle) setTimeout(() => resolve(handle), 50);
          } catch (e) {
            reject(e);
          }
        });
        driver = createCordovaDriver(nativeDb);
      } else {
        driver = await createSqlJsDriver(typeof window !== 'undefined');
      }
      await driver.execBatch(SCHEMA_STATEMENTS);
      activeDriver = driver;
      return driver;
    })().catch((err) => {
      driverPromise = undefined;
      throw err;
    });
  }
  return driverPromise;
}

export async function dbQuery<T = SqlRow>(sql: string, params: SqlParam[] = []): Promise<T[]> {
  const db = await getDb();
  return db.query<T>(sql, params);
}

export async function dbQueryOne<T = SqlRow>(
  sql: string,
  params: SqlParam[] = [],
): Promise<T | null> {
  const rows = await dbQuery<T>(sql, params);
  return rows[0] ?? null;
}

export async function dbRun(sql: string, params: SqlParam[] = []): Promise<{ rowsAffected: number }> {
  const db = await getDb();
  return db.run(sql, params);
}

export async function getDatabaseStats(userId?: string): Promise<{
  engine: 'cordova-sqlite' | 'sql.js';
  dbName: string;
  courseCount: number;
  assignmentCount: number;
  notificationCount: number;
}> {
  const db = await getDb();
  if (!userId) {
    return {
      engine: db.engine,
      dbName: 'yunxiaoling.db',
      courseCount: 0,
      assignmentCount: 0,
      notificationCount: 0,
    };
  }
  const [c] = await db.query<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM courses WHERE user_id = ?', [userId]);
  const [a] = await db.query<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM assignments WHERE user_id = ?', [userId]);
  const [n] = await db.query<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ?', [userId]);
  return {
    engine: db.engine,
    dbName: 'yunxiaoling.db',
    courseCount: Number(c?.cnt || 0),
    assignmentCount: Number(a?.cnt || 0),
    notificationCount: Number(n?.cnt || 0),
  };
}
