/** @description 本地提醒设置、站内消息中心与 Android 原生定时通知同步。 */
import { uid } from '../api/error';
import type { Notice, Page } from '../api/types';
import { dbQuery, dbQueryOne, dbRun } from '../db/sqlite';
import { ensureDefaultUserSettings } from '../db/seed';
import { cancelNativeReminder, scheduleNativeReminder } from '../native/yunxiaolingPlugin';

export interface ReminderSettings {
  onsiteEnabled: boolean;
  nativePushEnabled: boolean;
  vibrateEnabled: boolean;
  sharedUpdateEnabled: boolean;
  offsetMinutes: number[];
  timezone: string;
  exactAlarmAllowed?: boolean;
}

interface ReminderRow {
  onsite_enabled: number;
  native_push_enabled: number;
  vibrate_enabled: number;
  offset_minutes_json: string;
  timezone: string;
}

interface NoticeRow {
  id: string;
  title: string;
  body: string;
  kind: string;
  assignment_id: string | null;
  course_id: string | null;
  read_at: string | null;
  created_at: string;
}

export async function getReminderSettings(userId: string): Promise<ReminderSettings> {
  await ensureDefaultUserSettings(userId);
  const row = await dbQueryOne<ReminderRow>(
    'SELECT * FROM reminder_settings WHERE user_id = ?',
    [userId],
  );
  let offsets = [180];
  try {
    const parsed = JSON.parse(row?.offset_minutes_json || '[180]');
    if (Array.isArray(parsed) && parsed.length) offsets = parsed.map(Number);
  } catch {
    offsets = [180];
  }
  return {
    onsiteEnabled: row ? row.onsite_enabled === 1 : true,
    nativePushEnabled: row ? row.native_push_enabled === 1 : true,
    vibrateEnabled: row ? row.vibrate_enabled === 1 : true,
    sharedUpdateEnabled: false,
    offsetMinutes: offsets,
    timezone: row?.timezone || 'Asia/Shanghai',
  };
}

export async function saveReminderSettings(
  userId: string,
  input: Partial<ReminderSettings>,
): Promise<ReminderSettings> {
  const current = await getReminderSettings(userId);
  const next: ReminderSettings = {
    onsiteEnabled: input.onsiteEnabled ?? current.onsiteEnabled,
    nativePushEnabled: input.nativePushEnabled ?? current.nativePushEnabled,
    vibrateEnabled: input.vibrateEnabled ?? current.vibrateEnabled,
    sharedUpdateEnabled: false,
    offsetMinutes:
      Array.isArray(input.offsetMinutes) && input.offsetMinutes.length
        ? input.offsetMinutes.map(Number)
        : current.offsetMinutes,
    timezone: input.timezone || current.timezone || 'Asia/Shanghai',
  };
  const now = new Date().toISOString();
  await dbRun(
    `INSERT OR REPLACE INTO reminder_settings
     (user_id, onsite_enabled, native_push_enabled, vibrate_enabled, offset_minutes_json, timezone, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      next.onsiteEnabled ? 1 : 0,
      next.nativePushEnabled ? 1 : 0,
      next.vibrateEnabled ? 1 : 0,
      JSON.stringify(next.offsetMinutes),
      next.timezone,
      now,
    ],
  );
  const sync = await syncAllNativeReminders(userId);
  return { ...next, exactAlarmAllowed: sync.exactAllowed };
}

export async function createInAppNotice(
  userId: string,
  input: { title: string; body: string; kind?: string; assignmentId?: string; courseId?: string },
): Promise<void> {
  const settings = await getReminderSettings(userId);
  if (!settings.onsiteEnabled) return;
  const now = new Date().toISOString();
  await dbRun(
    `INSERT INTO notifications (id, user_id, title, body, kind, assignment_id, course_id, read_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    [
      uid('n'),
      userId,
      input.title,
      input.body,
      input.kind || 'REMINDER',
      input.assignmentId || null,
      input.courseId || null,
      now,
    ],
  );
}

export async function syncAssignmentNativeReminder(
  userId: string,
  assignment: {
    id: string;
    title: string;
    courseName: string;
    dueAt: string;
    completionStatus: string;
    isArchived: boolean;
  },
): Promise<{ scheduled: boolean; exact: boolean }> {
  const settings = await getReminderSettings(userId);
  const dueMs = Date.parse(assignment.dueAt);
  if (
    !settings.nativePushEnabled ||
    assignment.completionStatus === 'COMPLETED' ||
    assignment.isArchived ||
    !Number.isFinite(dueMs) ||
    dueMs <= Date.now()
  ) {
    await cancelNativeReminder(assignment.id);
    return { scheduled: false, exact: true };
  }
  const offsetMin = settings.offsetMinutes[0] || 180;
  const triggerAtMs = dueMs - offsetMin * 60_000;
  if (triggerAtMs <= Date.now()) {
    await cancelNativeReminder(assignment.id);
    return { scheduled: false, exact: true };
  }
  return scheduleNativeReminder({
    id: assignment.id,
    assignmentId: assignment.id,
    title: `作业截止提醒 · ${assignment.courseName}`,
    body: `《${assignment.title}》将在 ${offsetMin >= 1440 ? '1 天' : offsetMin >= 60 ? `${Math.round(offsetMin / 60)} 小时` : `${offsetMin} 分钟`}后截止`,
    triggerAtMs,
    vibrate: settings.vibrateEnabled,
  });
}

export async function syncAllNativeReminders(
  userId: string,
): Promise<{ scheduledCount: number; exactAllowed: boolean }> {
  const rows = await dbQuery<{
    id: string;
    title: string;
    due_at: string;
    completion_status: string;
    course_name: string;
    course_status: string;
  }>(
    `SELECT a.id, a.title, a.due_at, a.completion_status, c.name AS course_name, c.status AS course_status
     FROM assignments a
     JOIN courses c ON c.id = a.course_id
     WHERE a.user_id = ?`,
    [userId],
  );
  let scheduledCount = 0;
  let exactAllowed = true;
  for (const r of rows) {
    const res = await syncAssignmentNativeReminder(userId, {
      id: r.id,
      title: r.title,
      courseName: r.course_name,
      dueAt: r.due_at,
      completionStatus: r.completion_status,
      isArchived: r.course_status === 'ARCHIVED',
    });
    if (res.scheduled) {
      scheduledCount++;
      if (!res.exact) exactAllowed = false;
    }
  }
  return { scheduledCount, exactAllowed };
}

export async function listNotifications(
  userId: string,
  params: { page?: number; pageSize?: number; kind?: string } = {},
): Promise<Page<Notice>> {
  const page = Math.max(1, Number(params.page || 1));
  const pageSize = Math.min(50, Math.max(1, Number(params.pageSize || 30)));
  const rows = params.kind
    ? await dbQuery<NoticeRow>(
        'SELECT * FROM notifications WHERE user_id = ? AND kind = ? ORDER BY created_at DESC',
        [userId, params.kind],
      )
    : await dbQuery<NoticeRow>(
        'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC',
        [userId],
      );
  const offset = (page - 1) * pageSize;
  const items: Notice[] = rows.slice(offset, offset + pageSize).map((r) => ({
    id: r.id,
    title: r.title,
    body: r.body,
    kind: r.kind,
    readAt: r.read_at,
    assignmentId: r.assignment_id || undefined,
    courseId: r.course_id || undefined,
    createdAt: r.created_at,
  }));
  return { items, total: rows.length, page, pageSize };
}

export async function getUnreadCount(userId: string): Promise<{ count: number }> {
  const row = await dbQueryOne<{ cnt: number }>(
    'SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND read_at IS NULL',
    [userId],
  );
  return { count: Number(row?.cnt || 0) };
}

export async function markNotificationRead(userId: string, noticeId: string): Promise<{ ok: boolean }> {
  const now = new Date().toISOString();
  await dbRun(
    'UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?',
    [now, noticeId, userId],
  );
  return { ok: true };
}

export async function markAllNotificationsRead(userId: string): Promise<{ ok: boolean }> {
  const now = new Date().toISOString();
  await dbRun('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', [
    now,
    userId,
  ]);
  return { ok: true };
}
