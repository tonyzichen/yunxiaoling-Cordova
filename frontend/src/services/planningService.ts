/** @description 本地周课表网格管理与确定性智能作业时间槽规划引擎。 */
import type { GridCell, Plan, PlanTask, Risk, TimeUse, WeeklyGrid } from '../api/planning';
import { dbQuery, dbQueryOne, dbRun } from '../db/sqlite';
import { ensureDefaultUserSettings } from '../db/seed';
import { dateKey } from '../utils/time';
import { planningSlotNames } from '../utils/planningAgenda';
import { fetchAllUserTasks, updateAssignment } from './assignmentService';

const SLOT_WINDOWS: [string, string, number][] = [
  ['08:00', '10:00', 110],
  ['10:15', '12:00', 100],
  ['14:00', '16:00', 110],
  ['16:15', '18:00', 100],
  ['19:00', '20:30', 90],
  ['20:45', '22:15', 90],
];

interface GridMetaRow {
  user_id: string;
  first_week: string | null;
  version: number;
  plan_version: number;
}

interface GridCellRow {
  id: string;
  scope: string;
  weekday: number;
  date_key: string;
  slot: number;
  state: string;
  courses_json: string;
  needs_review: number;
  manual: number;
}

function mondayOfWeek(dateStr?: string): string {
  const baseStr = dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : dateKey(Date.now());
  const d = new Date(baseStr + 'T00:00:00Z');
  const offset = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function weekdayOfDate(dateStr: string): number {
  const day = new Date(dateStr + 'T00:00:00Z').getUTCDay();
  return day === 0 ? 7 : day;
}

async function ensureGridInitialized(userId: string): Promise<GridMetaRow> {
  await ensureDefaultUserSettings(userId);
  const existingCells = await dbQuery<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM study_grid_cells WHERE user_id = ? AND scope = 'WEEKLY'",
    [userId],
  );
  if (!existingCells[0] || Number(existingCells[0].cnt) === 0) {
    for (let weekday = 1; weekday <= 7; weekday++) {
      for (let slot = 0; slot < 6; slot++) {
        const state: TimeUse = slot >= 4 ? 'WORK' : 'FREE';
        await dbRun(
          `INSERT OR IGNORE INTO study_grid_cells
           (id, user_id, scope, weekday, date_key, slot, state, courses_json, needs_review, manual)
           VALUES (?, ?, 'WEEKLY', ?, '', ?, ?, '[]', 0, 0)`,
          [`${userId}_w_${weekday}_${slot}`, userId, weekday, slot, state],
        );
      }
    }
  }
  const meta = await dbQueryOne<GridMetaRow>('SELECT * FROM study_grid_meta WHERE user_id = ?', [userId]);
  return meta || { user_id: userId, first_week: mondayOfWeek(), version: 1, plan_version: 1 };
}

export async function getWeeklyGrid(userId: string, week?: string): Promise<WeeklyGrid> {
  const meta = await ensureGridInitialized(userId);
  const weekStart = mondayOfWeek(week);
  const rows = await dbQuery<GridCellRow>('SELECT * FROM study_grid_cells WHERE user_id = ?', [userId]);

  const weeklyMap = new Map<string, GridCellRow>();
  const dateMap = new Map<string, GridCellRow>();
  for (const r of rows) {
    if (r.scope === 'DATE' && r.date_key) {
      dateMap.set(`${r.date_key}_${r.slot}`, r);
    } else {
      weeklyMap.set(`${r.weekday}_${r.slot}`, r);
    }
  }

  const cells: GridCell[] = [];
  for (let slot = 0; slot < 6; slot++) {
    for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
      const d = addDays(weekStart, dayIdx);
      const weekday = dayIdx + 1;
      const row = dateMap.get(`${d}_${slot}`) || weeklyMap.get(`${weekday}_${slot}`);
      let courses: string[] = [];
      try {
        const parsed = JSON.parse(row?.courses_json || '[]');
        if (Array.isArray(parsed)) courses = parsed.map(String);
      } catch {
        courses = [];
      }
      cells.push({
        date: d,
        weekday,
        slot,
        label: planningSlotNames[slot] || `时段 ${slot + 1}`,
        state: (row?.state as TimeUse) || 'FREE',
        courses,
        needsReview: row?.needs_review === 1,
        manual: row?.manual === 1,
        conflict: false,
      });
    }
  }

  return {
    version: Number(meta.version || 1),
    planVersion: Number(meta.plan_version || 1),
    weekStart,
    firstWeek: meta.first_week,
    needsWeek: !meta.first_week,
    cells,
  };
}

export async function updateWeeklyGrid(
  userId: string,
  body: {
    date?: string;
    weekday?: number;
    slot?: number;
    state?: TimeUse;
    scope?: string;
    currentWeek?: number;
    courseName?: string;
  },
): Promise<WeeklyGrid> {
  await ensureGridInitialized(userId);
  const now = new Date().toISOString();

  if (typeof body.currentWeek === 'number' && body.currentWeek >= 1 && body.currentWeek <= 30) {
    const thisMonday = mondayOfWeek();
    const firstWeek = addDays(thisMonday, -(body.currentWeek - 1) * 7);
    await dbRun(
      'UPDATE study_grid_meta SET first_week = ?, version = version + 1, updated_at = ? WHERE user_id = ?',
      [firstWeek, now, userId],
    );
    return getWeeklyGrid(userId);
  }

  if (typeof body.slot === 'number') {
    const weekday = body.weekday || (body.date ? weekdayOfDate(body.date) : 1);
    const scope = body.scope === 'DATE' && body.date ? 'DATE' : 'WEEKLY';
    const dKey = scope === 'DATE' ? body.date || '' : '';
    const cellId =
      scope === 'DATE' ? `${userId}_d_${dKey}_${body.slot}` : `${userId}_w_${weekday}_${body.slot}`;

    const existing = await dbQueryOne<GridCellRow>('SELECT * FROM study_grid_cells WHERE id = ?', [cellId]);
    let nextState: TimeUse = body.state || (existing?.state as TimeUse) || 'FREE';
    let nextCourses = existing?.courses_json || '[]';

    if (body.courseName !== undefined) {
      const names = body.courseName
        .split(/[、,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      nextCourses = JSON.stringify(names);
      if (names.length) nextState = 'CLASS';
    } else if (body.state && body.state !== 'CLASS') {
      nextCourses = '[]';
    }

    await dbRun(
      `INSERT OR REPLACE INTO study_grid_cells
       (id, user_id, scope, weekday, date_key, slot, state, courses_json, needs_review, manual)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1)`,
      [cellId, userId, scope, weekday, dKey, body.slot, nextState, nextCourses],
    );
    await dbRun(
      'UPDATE study_grid_meta SET version = version + 1, updated_at = ? WHERE user_id = ?',
      [now, userId],
    );
  }

  await rebuildLocalPlan(userId);
  return getWeeklyGrid(userId, body.date);
}

/** 根据用户课表网格与本地未完成作业，按截止时间升序生成 14 天学习时间块与风险评估。 */
export async function rebuildLocalPlan(userId: string): Promise<Plan> {
  const meta = await ensureGridInitialized(userId);
  const nowMs = Date.now();
  const asOf = new Date(nowMs).toISOString();
  const today = dateKey(nowMs);
  const until = addDays(today, 14);

  const allTasks = await fetchAllUserTasks(userId);
  const pending = allTasks
    .filter((t) => t.isPending)
    .sort((a, b) => Date.parse(a.dueAt || '') - Date.parse(b.dueAt || ''));

  const gridRows = await dbQuery<GridCellRow>('SELECT * FROM study_grid_cells WHERE user_id = ?', [userId]);
  const weeklyMap = new Map<string, GridCellRow>();
  const dateMap = new Map<string, GridCellRow>();
  for (const r of gridRows) {
    if (r.scope === 'DATE' && r.date_key) dateMap.set(`${r.date_key}_${r.slot}`, r);
    else weeklyMap.set(`${r.weekday}_${r.slot}`, r);
  }

  // 构建未来 14 天的可用 WORK 时段池
  interface SlotBucket {
    date: string;
    slot: number;
    startMs: number;
    endMs: number;
    remainingMinutes: number;
    cursorMs: number;
  }
  const buckets: SlotBucket[] = [];
  for (let offset = 0; offset < 14; offset++) {
    const d = addDays(today, offset);
    const weekday = weekdayOfDate(d);
    for (let slot = 0; slot < 6; slot++) {
      const cell = dateMap.get(`${d}_${slot}`) || weeklyMap.get(`${weekday}_${slot}`);
      if (cell?.state !== 'WORK') continue;
      const [startHm, endHm, cap] = SLOT_WINDOWS[slot];
      const startMs = Date.parse(`${d}T${startHm}:00+08:00`);
      const endMs = Date.parse(`${d}T${endHm}:00+08:00`);
      if (endMs <= nowMs + 15 * 60_000) continue;
      const effectiveStart = Math.max(startMs, nowMs + 10 * 60_000);
      const avail = Math.min(cap, Math.floor((endMs - effectiveStart) / 60_000));
      if (avail >= 20) {
        buckets.push({
          date: d,
          slot,
          startMs: effectiveStart,
          endMs,
          remainingMinutes: avail,
          cursorMs: effectiveStart,
        });
      }
    }
  }

  const planTasks: PlanTask[] = [];
  const blocks: Plan['blocks'] = [];
  const risks: Risk[] = [];
  const conflicts: { assignmentId: string; reason: string }[] = [];
  let shortfallMinutes = 0;

  for (const item of pending) {
    const dueMs = Date.parse(item.dueAt || '');
    const required = item.estimatedMinutes && item.estimatedMinutes > 0 ? item.estimatedMinutes : 60;
    let remaining = required;
    let allocated = 0;
    let part = 1;

    for (const bucket of buckets) {
      if (remaining <= 0) break;
      if (bucket.remainingMinutes < 15) continue;
      if (bucket.cursorMs >= dueMs) continue;
      const maxBeforeDue = Math.floor((dueMs - bucket.cursorMs) / 60_000);
      const take = Math.min(remaining, bucket.remainingMinutes, maxBeforeDue);
      if (take < 15) continue;

      const blockStart = bucket.cursorMs;
      const blockEnd = blockStart + take * 60_000;
      blocks.push({
        assignmentId: item.id,
        part: part++,
        start: new Date(blockStart).toISOString(),
        end: new Date(blockEnd).toISOString(),
        date: bucket.date,
        slot: bucket.slot,
      });
      bucket.cursorMs = blockEnd;
      bucket.remainingMinutes -= take;
      allocated += take;
      remaining -= take;
    }

    let unplannedReason: string | undefined;
    if (remaining > 0) {
      shortfallMinutes += remaining;
      unplannedReason = `截止前可用作业时段不足，还差约 ${remaining} 分钟`;
      conflicts.push({ assignmentId: item.id, reason: unplannedReason });
    }

    const level: Risk['level'] =
      remaining > 0 || item.isNearDeadline ? 'HIGH' : item.isDueSoon ? 'MEDIUM' : 'LOW';
    risks.push({
      assignmentId: item.id,
      title: item.title,
      dueAt: item.dueAt || '',
      level,
      explanation:
        remaining > 0
          ? `距截止可用作业时段不足，建议在课表中额外腾出 ${remaining} 分钟`
          : item.isNearDeadline
            ? '24 小时内截止，请优先按排程推进'
            : '截止前作业时段充足，可按计划完成',
      availableMinutes: allocated,
      cumulativeMinutes: required,
      suggestion: remaining > 0 ? '可在课表网格中将空闲时段标记为「作业」后重新排程' : undefined,
    });

    planTasks.push({
      assignmentId: item.id,
      title: item.title,
      version: item.version,
      estimateState: null,
      personalEstimateMinutes: item.estimatedMinutes ?? null,
      allocatedMinutes: allocated,
      requiredMinutes: required,
      compressed: remaining > 0,
      needsAdjustment: false,
      dueAt: item.dueAt || '',
      estimate: {
        minutes: required,
        low: Math.max(20, Math.round(required * 0.8)),
        high: Math.round(required * 1.25),
        complexity: required >= 120 ? 'HIGH' : required >= 60 ? 'MEDIUM' : 'LOW',
        explanation: item.estimatedMinutes ? '按个人估时安排' : '默认参考估时（60 分钟），可点击修改',
        source: item.estimatedMinutes ? 'USER' : 'RULE',
      },
      unplannedReason,
    });
  }

  const nextPlanVersion = Number(meta.plan_version || 1) + 1;
  const plan: Plan = {
    shortfallMinutes,
    planVersion: nextPlanVersion,
    conflicts,
    asOf,
    until,
    algorithm: 'LOCAL_EDF_V1',
    fallback: false,
    configured: buckets.length > 0,
    tasks: planTasks,
    risks,
    blocks,
  };

  await dbRun('UPDATE study_grid_meta SET plan_version = ?, updated_at = ? WHERE user_id = ?', [
    nextPlanVersion,
    asOf,
    userId,
  ]);
  await dbRun(
    'INSERT OR REPLACE INTO study_plans (user_id, plan_version, plan_json, updated_at) VALUES (?, ?, ?, ?)',
    [userId, nextPlanVersion, JSON.stringify(plan), asOf],
  );
  return plan;
}

export async function getPlanPreview(userId: string): Promise<Plan | null> {
  const row = await dbQueryOne<{ plan_json: string }>(
    'SELECT plan_json FROM study_plans WHERE user_id = ?',
    [userId],
  );
  if (!row) return null;
  try {
    return JSON.parse(row.plan_json) as Plan;
  } catch {
    return null;
  }
}

export async function savePersonalEstimate(
  userId: string,
  assignmentId: string,
  minutes: number,
): Promise<{ ok: boolean }> {
  await updateAssignment(userId, assignmentId, { estimatedMinutes: minutes });
  await rebuildLocalPlan(userId);
  return { ok: true };
}

export async function adjustPlanTask(
  userId: string,
  assignmentId: string,
  body: { action?: string; minutes?: number; date?: string; slot?: number },
): Promise<Plan> {
  if (body.action === 'SET_MINUTES' && body.minutes && body.minutes > 0) {
    await updateAssignment(userId, assignmentId, { estimatedMinutes: body.minutes });
  } else if (body.date && typeof body.slot === 'number') {
    await updateWeeklyGrid(userId, {
      date: body.date,
      slot: body.slot,
      state: 'WORK',
      scope: 'DATE',
    });
  }
  return rebuildLocalPlan(userId);
}
