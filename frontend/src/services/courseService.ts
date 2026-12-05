/** @description 课程本地 SQLite 增删改查、归档恢复与批量导入。 */
import { ApiError, uid } from '../api/error';
import type {
  Course,
  CourseImportResult,
  Page,
  SubmissionMethod,
} from '../api/types';
import { dbQuery, dbQueryOne, dbRun } from '../db/sqlite';
import { cancelNativeReminder } from '../native/yunxiaolingPlugin';

interface CourseRow {
  id: string;
  user_id: string;
  name: string;
  color: string;
  teacher_name: string | null;
  description: string | null;
  default_submission_method: string | null;
  status: string;
  version: number;
  created_at: string;
  updated_at: string;
}

const COURSE_PALETTE = ['#247aff', '#21a46f', '#ef7b1b', '#7f56d9', '#e54865', '#0e9f9f'];

export function pickCourseColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return COURSE_PALETTE[hash % COURSE_PALETTE.length];
}

function toCourse(row: CourseRow): Course {
  const archived = row.status === 'ARCHIVED';
  return {
    id: row.id,
    name: row.name,
    color: row.color || '#247aff',
    teacherName: row.teacher_name || undefined,
    description: row.description || undefined,
    defaultSubmissionMethod: (row.default_submission_method as SubmissionMethod) || 'OTHER',
    allowJoin: false,
    everShareable: false,
    status: archived ? 'ARCHIVED' : 'ACTIVE',
    version: Number(row.version || 1),
    myRole: 'OWNER',
    memberCount: 1,
    myMemberVersion: 1,
    pendingCount: 0,
    assignmentAction: archived ? 'READ_ONLY' : 'SAVE',
    permissions: {
      canCreate: !archived,
      canEdit: !archived,
      canInvite: false,
      canSetAllowJoin: false,
      canShareCourse: false,
      canViewMiniProgramCode: false,
      canReview: false,
      canManageMembers: false,
      canArchive: !archived,
      canRestore: archived,
      canDelete: true,
      canTransfer: false,
      canLeave: false,
    },
  };
}

export async function listCourses(
  userId: string,
  params: { status?: string; page?: number; pageSize?: number } = {},
): Promise<Page<Course>> {
  const page = Math.max(1, Number(params.page || 1));
  const pageSize = Math.min(100, Math.max(1, Number(params.pageSize || 30)));
  const status = params.status === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE';

  const rows = await dbQuery<CourseRow>(
    `SELECT * FROM courses WHERE user_id = ? AND status = ? ORDER BY created_at DESC`,
    [userId, status],
  );
  const offset = (page - 1) * pageSize;
  const items = rows.slice(offset, offset + pageSize).map(toCourse);
  return { items, total: rows.length, page, pageSize };
}

export async function listAllActiveCourses(userId: string): Promise<Course[]> {
  const rows = await dbQuery<CourseRow>(
    `SELECT * FROM courses WHERE user_id = ? AND status = 'ACTIVE' ORDER BY created_at DESC`,
    [userId],
  );
  return rows.map(toCourse);
}

export async function getCourse(userId: string, courseId: string): Promise<Course> {
  const row = await dbQueryOne<CourseRow>(
    'SELECT * FROM courses WHERE id = ? AND user_id = ?',
    [courseId, userId],
  );
  if (!row) throw new ApiError('NOT_FOUND', '课程不存在或已删除');
  return toCourse(row);
}

export async function createCourse(
  userId: string,
  input: {
    name?: string;
    teacherName?: string | null;
    description?: string | null;
    defaultSubmissionMethod?: SubmissionMethod | null;
    color?: string;
  },
): Promise<Course> {
  const name = (input.name || '').trim();
  if (!name) throw new ApiError('INVALID_INPUT', '请填写课程名称');
  const now = new Date().toISOString();
  const id = uid('c');
  const color = input.color || pickCourseColor(name);
  const method = input.defaultSubmissionMethod || 'OTHER';

  await dbRun(
    `INSERT INTO courses
     (id, user_id, name, color, teacher_name, description, default_submission_method, status, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 1, ?, ?)`,
    [
      id,
      userId,
      name,
      color,
      input.teacherName?.trim() || null,
      input.description?.trim() || null,
      method,
      now,
      now,
    ],
  );
  return getCourse(userId, id);
}

export async function updateCourse(
  userId: string,
  courseId: string,
  input: {
    name?: string;
    teacherName?: string | null;
    description?: string | null;
    defaultSubmissionMethod?: SubmissionMethod | null;
    expectedVersion?: number;
  },
): Promise<Course> {
  const existing = await getCourse(userId, courseId);
  if (input.expectedVersion && existing.version !== input.expectedVersion) {
    throw new ApiError('VERSION_CONFLICT', '课程已被更新，请刷新后重试');
  }
  const name = (input.name ?? existing.name).trim();
  if (!name) throw new ApiError('INVALID_INPUT', '请填写课程名称');
  const now = new Date().toISOString();

  await dbRun(
    `UPDATE courses
     SET name = ?, teacher_name = ?, description = ?, default_submission_method = ?, version = version + 1, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    [
      name,
      input.teacherName !== undefined ? input.teacherName?.trim() || null : existing.teacherName || null,
      input.description !== undefined ? input.description?.trim() || null : existing.description || null,
      input.defaultSubmissionMethod || existing.defaultSubmissionMethod || 'OTHER',
      now,
      courseId,
      userId,
    ],
  );
  return getCourse(userId, courseId);
}

export async function setCourseStatus(
  userId: string,
  courseId: string,
  status: 'ACTIVE' | 'ARCHIVED',
): Promise<Course> {
  await getCourse(userId, courseId);
  const now = new Date().toISOString();
  await dbRun(
    `UPDATE courses SET status = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
    [status, now, courseId, userId],
  );
  return getCourse(userId, courseId);
}

export async function deleteCourse(userId: string, courseId: string): Promise<{ deleted: boolean }> {
  await getCourse(userId, courseId);
  const rows = await dbQuery<{ id: string }>(
    'SELECT id FROM assignments WHERE course_id = ? AND user_id = ?',
    [courseId, userId],
  );
  for (const row of rows) {
    await cancelNativeReminder(row.id);
  }
  await dbRun(
    'DELETE FROM assignment_changes WHERE assignment_id IN (SELECT id FROM assignments WHERE course_id = ? AND user_id = ?)',
    [courseId, userId],
  );
  await dbRun('DELETE FROM assignments WHERE course_id = ? AND user_id = ?', [courseId, userId]);
  await dbRun('DELETE FROM courses WHERE id = ? AND user_id = ?', [courseId, userId]);
  return { deleted: true };
}

export async function importCoursesBatch(
  userId: string,
  items: { name: string; teacherName?: string | null; description?: string | null; allowDuplicate?: boolean }[],
): Promise<CourseImportResult> {
  const existing = await dbQuery<CourseRow>('SELECT * FROM courses WHERE user_id = ?', [userId]);
  const existingNames = new Set(existing.map((c) => c.name.trim().toLowerCase()));
  const created: { id: string; name: string }[] = [];
  const skipped: { name: string; reason: string }[] = [];

  for (const item of items) {
    const name = (item.name || '').trim();
    if (!name) {
      skipped.push({ name: '未命名课程', reason: '课程名称为空' });
      continue;
    }
    if (!item.allowDuplicate && existingNames.has(name.toLowerCase())) {
      skipped.push({ name, reason: '已存在同名课程' });
      continue;
    }
    const course = await createCourse(userId, {
      name,
      teacherName: item.teacherName,
      description: item.description,
    });
    existingNames.add(name.toLowerCase());
    created.push({ id: course.id, name: course.name });
  }

  return {
    createdCount: created.length,
    skippedCount: skipped.length,
    created,
    skipped,
  };
}
