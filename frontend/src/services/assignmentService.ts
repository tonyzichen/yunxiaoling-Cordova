/** @description 作业本地 SQLite CRUD、截止窗口判定、首页统计、日历视图与原生提醒联动。 */
import { ApiError, uid } from '../api/error';
import type {
  Agenda,
  Draft,
  Page,
  SaveResult,
  SubmissionMethod,
  Task,
} from '../api/types';
import { dbQuery, dbQueryOne, dbRun } from '../db/sqlite';
import { cancelNativeReminder, triggerNativeVibration } from '../native/yunxiaolingPlugin';
import { getCourse } from './courseService';
import {
  createInAppNotice,
  getReminderSettings,
  syncAssignmentNativeReminder,
} from './notificationService';

interface AssignmentJoinRow {
  id: string;
  user_id: string;
  course_id: string;
  title: string;
  description: string | null;
  due_at: string;
  submission_method: string;
  estimated_minutes: number | null;
  completion_status: string;
  completed_at: string | null;
  source_type: string | null;
  source_text: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  course_name: string;
  course_color: string;
  teacher_name: string | null;
  course_status: string;
}

const HOUR_MS = 3600_000;

function toBeijingDateKey(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso.slice(0, 10);
  const d = new Date(ms + 8 * HOUR_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function hydrateTask(row: AssignmentJoinRow, nowMs = Date.now()): Task {
  const dueMs = Date.parse(row.due_at);
  const isArchived = row.course_status === 'ARCHIVED';
  const isExpired = Number.isFinite(dueMs) && dueMs <= nowMs;
  const completed = row.completion_status === 'COMPLETED';
  const isPending = !completed && !isExpired && !isArchived;
  const remaining = dueMs - nowMs;
  const isNearDeadline = isPending && remaining <= 24 * HOUR_MS;
  const isDueSoon = isPending && remaining <= 72 * HOUR_MS;

  return {
    id: row.id,
    assignmentId: row.id,
    courseId: row.course_id,
    courseName: row.course_name,
    courseColor: row.course_color || '#247aff',
    teacherName: row.teacher_name || undefined,
    title: row.title,
    description: row.description,
    dueAt: row.due_at,
    submissionMethod: (row.submission_method as SubmissionMethod) || 'OTHER',
    estimatedMinutes: row.estimated_minutes,
    sourceType: (row.source_type as Draft['sourceType']) || 'FORM',
    sourceText: row.source_text,
    version: Number(row.version || 1),
    visibility: 'PERSONAL',
    completionStatus: completed ? 'COMPLETED' : 'NOT_COMPLETED',
    completedAt: row.completed_at,
    isExpired,
    isArchived,
    isPending,
    isDueSoon,
    isNearDeadline,
    canHandle: !isExpired && !isArchived,
    canEdit: !isArchived,
    canShare: true,
    asOf: new Date(nowMs).toISOString(),
    updatedAt: row.updated_at,
    estimateState: row.estimated_minutes ? 'READY' : 'REFERENCE',
  };
}

const BASE_SELECT = `
  SELECT a.*, c.name AS course_name, c.color AS course_color, c.teacher_name, c.status AS course_status
  FROM assignments a
  JOIN courses c ON c.id = a.course_id
`;

export async function fetchAllUserTasks(userId: string): Promise<Task[]> {
  const rows = await dbQuery<AssignmentJoinRow>(
    `${BASE_SELECT} WHERE a.user_id = ? ORDER BY a.due_at ASC`,
    [userId],
  );
  const nowMs = Date.now();
  return rows.map((r) => hydrateTask(r, nowMs));
}

export async function getDashboard(userId: string) {
  const nowMs = Date.now();
  const all = await fetchAllUserTasks(userId);
  const pending = all
    .filter((t) => t.isPending)
    .sort((a, b) => Date.parse(a.dueAt || '') - Date.parse(b.dueAt || ''));

  return {
    pendingCount: pending.length,
    dueSoonCount: pending.filter((t) => t.isDueSoon).length,
    nearDeadlineCount: pending.filter((t) => t.isNearDeadline).length,
    pendingAssignments: pending.slice(0, 5),
    asOf: new Date(nowMs).toISOString(),
  };
}

export async function listAssignments(
  userId: string,
  params: {
    page?: number;
    pageSize?: number;
    status?: string;
    courseId?: string;
    view?: string;
  } = {},
): Promise<Page<Task>> {
  const page = Math.max(1, Number(params.page || 1));
  const pageSize = Math.min(100, Math.max(1, Number(params.pageSize || 30)));
  const all = await fetchAllUserTasks(userId);

  let filtered = all;
  if (params.courseId) {
    filtered = filtered.filter((t) => t.courseId === params.courseId);
  }
  if (params.view === 'HISTORY') {
    filtered = filtered
      .filter((t) => t.isExpired || t.isArchived)
      .sort((a, b) => Date.parse(b.dueAt || '') - Date.parse(a.dueAt || ''));
  } else {
    if (params.view === 'CURRENT') {
      filtered = filtered.filter((t) => !t.isExpired && !t.isArchived);
    }
    switch (params.status) {
      case 'NOT_COMPLETED':
        filtered = filtered.filter((t) => t.isPending);
        break;
      case 'COMPLETED':
        filtered = filtered.filter((t) => t.completionStatus === 'COMPLETED');
        break;
      case 'DUE_SOON':
        filtered = filtered.filter((t) => t.isDueSoon);
        break;
      case 'NEAR_DEADLINE':
        filtered = filtered.filter((t) => t.isNearDeadline);
        break;
      default:
        break;
    }
    filtered.sort((a, b) => {
      if (a.isPending !== b.isPending) return a.isPending ? -1 : 1;
      return Date.parse(a.dueAt || '') - Date.parse(b.dueAt || '');
    });
  }

  const offset = (page - 1) * pageSize;
  return {
    items: filtered.slice(offset, offset + pageSize),
    total: filtered.length,
    page,
    pageSize,
    asOf: new Date().toISOString(),
  };
}

export async function getAssignment(userId: string, assignmentId: string): Promise<Task> {
  const row = await dbQueryOne<AssignmentJoinRow>(
    `${BASE_SELECT} WHERE a.id = ? AND a.user_id = ?`,
    [assignmentId, userId],
  );
  if (!row) throw new ApiError('NOT_FOUND', '作业不存在或已删除');
  return hydrateTask(row);
}

export async function createAssignment(userId: string, draft: Draft): Promise<SaveResult> {
  if (!draft.courseId) throw new ApiError('INVALID_INPUT', '请选择所属课程');
  const title = (draft.title || '').trim();
  if (!title) throw new ApiError('INVALID_INPUT', '请填写作业标题');
  if (!draft.dueAt || !Number.isFinite(Date.parse(draft.dueAt))) {
    throw new ApiError('INVALID_INPUT', '请填写有效的截止时间');
  }

  const course = await getCourse(userId, draft.courseId);
  if (course.status === 'ARCHIVED') {
    throw new ApiError('COURSE_ARCHIVED', '已归档课程不支持新增作业');
  }

  const now = new Date().toISOString();
  const id = uid('a');
  const method = draft.submissionMethod || course.defaultSubmissionMethod || 'OTHER';
  const est =
    typeof draft.estimatedMinutes === 'number' && draft.estimatedMinutes > 0
      ? Math.round(draft.estimatedMinutes)
      : null;

  await dbRun(
    `INSERT INTO assignments
     (id, user_id, course_id, title, description, due_at, submission_method, estimated_minutes,
      completion_status, completed_at, source_type, source_text, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'NOT_COMPLETED', NULL, ?, ?, 1, ?, ?)`,
    [
      id,
      userId,
      course.id,
      title,
      draft.description?.trim() || null,
      new Date(draft.dueAt).toISOString(),
      method,
      est,
      draft.sourceType || 'FORM',
      draft.sourceText || null,
      now,
      now,
    ],
  );

  await dbRun(
    'INSERT INTO assignment_changes (id, assignment_id, summary, created_at) VALUES (?, ?, ?, ?)',
    [uid('ch'), id, '创建作业', now],
  );

  const task = await getAssignment(userId, id);
  await syncAssignmentNativeReminder(userId, {
    id: task.id,
    title: task.title,
    courseName: task.courseName,
    dueAt: task.dueAt || '',
    completionStatus: task.completionStatus,
    isArchived: task.isArchived,
  });

  if (task.isNearDeadline) {
    const settings = await getReminderSettings(userId);
    if (settings.vibrateEnabled) void triggerNativeVibration(120);
    await createInAppNotice(userId, {
      title: '24 小时内临近截止作业',
      body: `已新增《${task.title}》（${task.courseName}），距离截止不足 24 小时。`,
      kind: 'DEADLINE',
      assignmentId: task.id,
      courseId: task.courseId,
    });
  }

  return { ...task, resultType: 'SAVED' };
}

export async function updateAssignment(
  userId: string,
  assignmentId: string,
  draft: Partial<Draft>,
): Promise<SaveResult> {
  const existing = await getAssignment(userId, assignmentId);
  if (existing.isArchived) throw new ApiError('COURSE_ARCHIVED', '归档课程下的作业不可编辑');
  if (draft.expectedVersion && existing.version !== draft.expectedVersion) {
    throw new ApiError('VERSION_CONFLICT', '作业已被修改，请刷新后重试');
  }

  const courseId = draft.courseId || existing.courseId;
  const course = await getCourse(userId, courseId);
  const title = (draft.title ?? existing.title).trim();
  if (!title) throw new ApiError('INVALID_INPUT', '请填写作业标题');
  const dueAt = draft.dueAt ? new Date(draft.dueAt).toISOString() : existing.dueAt!;
  const method = draft.submissionMethod || existing.submissionMethod || course.defaultSubmissionMethod || 'OTHER';
  const est =
    draft.estimatedMinutes !== undefined
      ? draft.estimatedMinutes
        ? Math.round(Number(draft.estimatedMinutes))
        : null
      : existing.estimatedMinutes ?? null;
  const now = new Date().toISOString();

  await dbRun(
    `UPDATE assignments
     SET course_id = ?, title = ?, description = ?, due_at = ?, submission_method = ?,
         estimated_minutes = ?, version = version + 1, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    [
      courseId,
      title,
      draft.description !== undefined ? draft.description?.trim() || null : existing.description || null,
      dueAt,
      method,
      est,
      now,
      assignmentId,
      userId,
    ],
  );

  await dbRun(
    'INSERT INTO assignment_changes (id, assignment_id, summary, created_at) VALUES (?, ?, ?, ?)',
    [uid('ch'), assignmentId, '更新作业内容', now],
  );

  const updated = await getAssignment(userId, assignmentId);
  await syncAssignmentNativeReminder(userId, {
    id: updated.id,
    title: updated.title,
    courseName: updated.courseName,
    dueAt: updated.dueAt || '',
    completionStatus: updated.completionStatus,
    isArchived: updated.isArchived,
  });

  return { ...updated, resultType: 'UPDATED' };
}

export async function deleteAssignment(userId: string, assignmentId: string): Promise<{ deleted: boolean }> {
  await getAssignment(userId, assignmentId);
  await dbRun('DELETE FROM assignment_changes WHERE assignment_id = ?', [assignmentId]);
  await dbRun('DELETE FROM assignments WHERE id = ? AND user_id = ?', [assignmentId, userId]);
  await cancelNativeReminder(assignmentId);
  return { deleted: true };
}

export async function completeAssignment(userId: string, assignmentId: string): Promise<Task> {
  const existing = await getAssignment(userId, assignmentId);
  if (!existing.canHandle) {
    throw new ApiError('NOT_HANDLABLE', '作业已截止或课程已归档，当前无法变更状态');
  }
  const now = new Date().toISOString();
  await dbRun(
    `UPDATE assignments SET completion_status = 'COMPLETED', completed_at = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
    [now, now, assignmentId, userId],
  );
  await cancelNativeReminder(assignmentId);
  return getAssignment(userId, assignmentId);
}

export async function reopenAssignment(userId: string, assignmentId: string): Promise<Task> {
  const existing = await getAssignment(userId, assignmentId);
  if (!existing.canHandle) {
    throw new ApiError('NOT_HANDLABLE', '作业已截止或课程已归档，无法撤销完成');
  }
  const now = new Date().toISOString();
  await dbRun(
    `UPDATE assignments SET completion_status = 'NOT_COMPLETED', completed_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?`,
    [now, assignmentId, userId],
  );
  const task = await getAssignment(userId, assignmentId);
  await syncAssignmentNativeReminder(userId, {
    id: task.id,
    title: task.title,
    courseName: task.courseName,
    dueAt: task.dueAt || '',
    completionStatus: task.completionStatus,
    isArchived: task.isArchived,
  });
  return task;
}

export async function getAssignmentChanges(
  userId: string,
  assignmentId: string,
): Promise<Page<{ id: string; summary: string; createdAt: string }>> {
  const rows = await dbQuery<{ id: string; summary: string; created_at: string }>(
    `SELECT id, summary, created_at FROM assignment_changes
     WHERE assignment_id IN (SELECT id FROM assignments WHERE id = ? AND user_id = ?)
     ORDER BY created_at DESC`,
    [assignmentId, userId],
  );
  return {
    items: rows.map((r) => ({ id: r.id, summary: r.summary, createdAt: r.created_at })),
    total: rows.length,
    page: 1,
    pageSize: 50,
  };
}

export async function getAgenda(userId: string): Promise<Agenda> {
  const nowMs = Date.now();
  const toMs = nowMs + 7 * 24 * HOUR_MS;
  const all = await fetchAllUserTasks(userId);
  const items = all
    .filter((t) => {
      const ms = Date.parse(t.dueAt || '');
      return !t.isArchived && Number.isFinite(ms) && ms >= nowMs && ms <= toMs;
    })
    .map((t) => ({ ...t, date: toBeijingDateKey(t.dueAt || '') }));

  return {
    items,
    assignmentCount: items.length,
    asOf: new Date(nowMs).toISOString(),
    from: toBeijingDateKey(new Date(nowMs).toISOString()),
    to: toBeijingDateKey(new Date(toMs).toISOString()),
  };
}

export async function getCalendarMonth(userId: string, month: string): Promise<Agenda> {
  const all = await fetchAllUserTasks(userId);
  const prefix = /^\d{4}-\d{2}$/.test(month) ? month : toBeijingDateKey(new Date().toISOString()).slice(0, 7);
  const items = all
    .map((t) => ({ ...t, date: toBeijingDateKey(t.dueAt || '') }))
    .filter((t) => t.date.startsWith(prefix));

  return {
    items,
    assignmentCount: items.length,
    asOf: new Date().toISOString(),
    from: `${prefix}-01`,
    to: `${prefix}-31`,
  };
}
