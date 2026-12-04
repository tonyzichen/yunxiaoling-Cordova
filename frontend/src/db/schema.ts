/** @description 云小铃本地 SQLite 数据库表结构定义（Android 与 Browser 共用）。 */

export const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    nickname TEXT NOT NULL,
    is_demo INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS courses (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#247aff',
    teacher_name TEXT,
    description TEXT,
    default_submission_method TEXT DEFAULT 'OTHER',
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_courses_user ON courses(user_id, status);`,

  `CREATE TABLE IF NOT EXISTS assignments (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    course_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    due_at TEXT NOT NULL,
    submission_method TEXT NOT NULL DEFAULT 'OTHER',
    estimated_minutes INTEGER,
    completion_status TEXT NOT NULL DEFAULT 'NOT_COMPLETED',
    completed_at TEXT,
    source_type TEXT DEFAULT 'FORM',
    source_text TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_assignments_user_due ON assignments(user_id, due_at);`,
  `CREATE INDEX IF NOT EXISTS idx_assignments_course ON assignments(course_id);`,

  `CREATE TABLE IF NOT EXISTS assignment_changes (
    id TEXT PRIMARY KEY,
    assignment_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_changes_assignment ON assignment_changes(assignment_id);`,

  `CREATE TABLE IF NOT EXISTS study_grid_meta (
    user_id TEXT PRIMARY KEY,
    first_week TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    plan_version INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS study_grid_cells (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    scope TEXT NOT NULL,
    weekday INTEGER NOT NULL,
    date_key TEXT NOT NULL DEFAULT '',
    slot INTEGER NOT NULL,
    state TEXT NOT NULL,
    courses_json TEXT NOT NULL DEFAULT '[]',
    needs_review INTEGER NOT NULL DEFAULT 0,
    manual INTEGER NOT NULL DEFAULT 0
  );`,
  `CREATE INDEX IF NOT EXISTS idx_grid_user ON study_grid_cells(user_id, scope);`,

  `CREATE TABLE IF NOT EXISTS study_plans (
    user_id TEXT PRIMARY KEY,
    plan_version INTEGER NOT NULL DEFAULT 1,
    plan_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS reminder_settings (
    user_id TEXT PRIMARY KEY,
    onsite_enabled INTEGER NOT NULL DEFAULT 1,
    native_push_enabled INTEGER NOT NULL DEFAULT 1,
    vibrate_enabled INTEGER NOT NULL DEFAULT 1,
    offset_minutes_json TEXT NOT NULL DEFAULT '[180]',
    timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    updated_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'REMINDER',
    assignment_id TEXT,
    course_id TEXT,
    read_at TEXT,
    created_at TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at);`,

  `CREATE TABLE IF NOT EXISTS ai_settings (
    user_id TEXT PRIMARY KEY,
    provider TEXT NOT NULL DEFAULT 'deepseek',
    base_url TEXT NOT NULL DEFAULT 'https://api.deepseek.com/v1',
    api_key TEXT NOT NULL DEFAULT '',
    chat_model TEXT NOT NULL DEFAULT 'deepseek-chat',
    vision_model TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );`,
];
