/** @description 本地账号注册、登录、一键演示登录与个人资料管理（SQLite 存储）。 */
import { ApiError, uid } from '../api/error';
import type { User } from '../api/types';
import { dbQuery, dbQueryOne, dbRun } from '../db/sqlite';
import { cancelNativeReminder } from '../native/yunxiaolingPlugin';
import {
  DEMO_NICKNAME,
  DEMO_USER_ID,
  DEMO_USERNAME,
  ensureDefaultUserSettings,
  hashPassword,
  resetUserDemoData,
  seedDemoContent,
} from '../db/seed';

interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  nickname: string;
  is_demo: number;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface LocalLoginResult {
  accessToken: string;
  expiresAt: string;
  user: User & { username?: string; isDemo?: boolean };
}

function toUser(row: UserRow): User & { username: string; isDemo: boolean } {
  return {
    id: row.id,
    nickname: row.nickname,
    status: row.status,
    username: row.username,
    isDemo: row.is_demo === 1,
  };
}

function makeLoginResult(row: UserRow): LocalLoginResult {
  const expiresAt = new Date(Date.now() + 365 * 24 * 3600_000).toISOString();
  return {
    accessToken: `local:${row.id}`,
    expiresAt,
    user: toUser(row),
  };
}

/** 从本地访问令牌解析当前用户 ID。 */
export function resolveUserIdFromToken(accessToken: string): string {
  if (!accessToken) throw new ApiError('UNAUTHENTICATED', '请先登录本地账号');
  if (accessToken.startsWith('local:')) return accessToken.slice(6);
  return accessToken;
}

export async function loginLocalAccount(usernameRaw: string, password: string): Promise<LocalLoginResult> {
  const username = usernameRaw.trim();
  if (!username) throw new ApiError('INVALID_INPUT', '请输入账号或学号');
  if (!password) throw new ApiError('INVALID_INPUT', '请输入密码');

  const row = await dbQueryOne<UserRow>('SELECT * FROM users WHERE username = ?', [username]);
  if (!row) throw new ApiError('AUTH_FAILED', '账号不存在，请先注册或点击一键体验');

  const hashed = await hashPassword(password);
  if (row.password_hash !== hashed) {
    throw new ApiError('AUTH_FAILED', '密码不正确，请重试');
  }

  await ensureDefaultUserSettings(row.id);
  return makeLoginResult(row);
}

export async function registerLocalAccount(
  usernameRaw: string,
  password: string,
  nicknameRaw?: string,
  withDemoData = false,
): Promise<LocalLoginResult> {
  const username = usernameRaw.trim();
  const nickname = (nicknameRaw || username).trim();
  if (username.length < 2 || username.length > 32) {
    throw new ApiError('INVALID_INPUT', '账号长度需在 2~32 个字符之间');
  }
  if (password.length < 4) {
    throw new ApiError('INVALID_INPUT', '密码长度至少为 4 位');
  }

  const existing = await dbQueryOne<UserRow>('SELECT id FROM users WHERE username = ?', [username]);
  if (existing) throw new ApiError('DUPLICATE_USER', '该账号已被注册，请直接登录');

  const now = new Date().toISOString();
  const id = uid('u');
  const passwordHash = await hashPassword(password);

  await dbRun(
    `INSERT INTO users (id, username, password_hash, nickname, is_demo, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, 'ACTIVE', ?, ?)`,
    [id, username, passwordHash, nickname, now, now],
  );
  await ensureDefaultUserSettings(id);
  if (withDemoData) {
    await seedDemoContent(id);
  }

  const created = await dbQueryOne<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
  if (!created) throw new ApiError('INTERNAL_ERROR', '账号创建失败');
  return makeLoginResult(created);
}

/** 一键体验演示账号：首次自动创建并预置校园示例课程、作业与课表。 */
export async function loginDemoAccount(): Promise<LocalLoginResult> {
  let row = await dbQueryOne<UserRow>('SELECT * FROM users WHERE id = ?', [DEMO_USER_ID]);
  if (!row) {
    const now = new Date().toISOString();
    const passwordHash = await hashPassword('demo1234');
    await dbRun(
      `INSERT INTO users (id, username, password_hash, nickname, is_demo, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, 'ACTIVE', ?, ?)`,
      [DEMO_USER_ID, DEMO_USERNAME, passwordHash, DEMO_NICKNAME, now, now],
    );
    await seedDemoContent(DEMO_USER_ID);
    row = await dbQueryOne<UserRow>('SELECT * FROM users WHERE id = ?', [DEMO_USER_ID]);
  } else {
    await ensureDefaultUserSettings(DEMO_USER_ID);
    const courseCheck = await dbQueryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM courses WHERE user_id = ?',
      [DEMO_USER_ID],
    );
    if (!courseCheck || Number(courseCheck.cnt) === 0) {
      await seedDemoContent(DEMO_USER_ID);
    }
  }
  if (!row) throw new ApiError('INTERNAL_ERROR', '演示账号初始化失败');
  return makeLoginResult(row);
}

export async function getCurrentUser(userId: string): Promise<User> {
  const row = await dbQueryOne<UserRow>('SELECT * FROM users WHERE id = ?', [userId]);
  if (!row) throw new ApiError('UNAUTHENTICATED', '本地账号会话不存在，请重新登录');
  return toUser(row);
}

export async function updateNickname(userId: string, nicknameRaw: string): Promise<User> {
  const nickname = nicknameRaw.trim();
  if (!nickname) throw new ApiError('INVALID_INPUT', '昵称不能为空');
  const now = new Date().toISOString();
  await dbRun('UPDATE users SET nickname = ?, updated_at = ? WHERE id = ?', [nickname, now, userId]);
  return getCurrentUser(userId);
}

export async function deleteLocalAccount(userId: string): Promise<void> {
  const rows = await dbQuery<{ id: string }>('SELECT id FROM assignments WHERE user_id = ?', [userId]);
  for (const row of rows) {
    await cancelNativeReminder(row.id);
  }
  await dbRun(
    'DELETE FROM assignment_changes WHERE assignment_id IN (SELECT id FROM assignments WHERE user_id = ?)',
    [userId],
  );
  await dbRun('DELETE FROM assignments WHERE user_id = ?', [userId]);
  await dbRun('DELETE FROM courses WHERE user_id = ?', [userId]);
  await dbRun('DELETE FROM study_grid_cells WHERE user_id = ?', [userId]);
  await dbRun('DELETE FROM study_grid_meta WHERE user_id = ?', [userId]);
  await dbRun('DELETE FROM study_plans WHERE user_id = ?', [userId]);
  await dbRun('DELETE FROM notifications WHERE user_id = ?', [userId]);
  await dbRun('DELETE FROM reminder_settings WHERE user_id = ?', [userId]);
  await dbRun('DELETE FROM ai_settings WHERE user_id = ?', [userId]);
  await dbRun('DELETE FROM users WHERE id = ?', [userId]);
}

export async function resetCurrentDemoData(userId: string): Promise<{ ok: boolean }> {
  await resetUserDemoData(userId);
  return { ok: true };
}
