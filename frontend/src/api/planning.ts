/** @description 规划数据契约及课表识别结果的临时传递。 */
import { get, post, token } from './client';

export interface TimeRange {
  start: string;
  end: string;
}
export interface Lesson extends TimeRange {
  key: string;
  name: string;
  courseId: string | null;
  weekday: number;
  startPeriod: number | null;
  endPeriod: number | null;
  weekMode: string;
  weeks: number[];
}
export interface RecognizedLesson {
  name: string;
  sourceText?: string;
  weekday?: number;
  start?: string;
  end?: string;
  startPeriod?: number;
  endPeriod?: number;
  weekMode?: string;
  weeks?: number[];
}
export interface StudySchedule {
  termStart: string;
  termEnd: string;
  periods: (TimeRange & { number: number })[];
  lessons: Lesson[];
  exceptions: (TimeRange & { lessonKey: string; date: string; newDate: string })[];
  studyWindows: (TimeRange & { weekday: number })[];
  busyWindows: (TimeRange & { date: string })[];
  maxSessionMinutes: number;
}
export interface Risk {
  assignmentId: string;
  title: string;
  dueAt: string;
  level: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';
  explanation: string;
  availableMinutes?: number;
  cumulativeMinutes?: number;
  continuousConflict?: boolean;
  suggestion?: string;
  score?: number;
}
export interface PlanTask {
  assignmentId: string;
  title: string;
  version: number;
  estimateState?: 'PENDING' | null;
  personalEstimateMinutes?: number | null;
  allocatedMinutes?: number;
  requiredMinutes?: number;
  compressed?: boolean;
  needsAdjustment?: boolean;
  fixed?: boolean;
  progress?: string;
  dueAt: string;
  estimate: {
    minutes: number;
    low: number;
    high: number;
    complexity: string;
    explanation: string;
    source: string;
  };
  unplannedReason?: string;
}

/** 返回估时仍在处理或使用规则估算时的提示。 */
export function estimateStatus(task: PlanTask): string {
  if (task.estimateState === 'PENDING') return 'AI 估时中';
  return task.estimate.source === 'RULE' ? '参考估时' : '';
}
export interface Plan {
  shortfallMinutes?: number;
  changedAssignmentIds?: string[];
  planVersion?: number;
  conflicts?: { assignmentId: string; reason: string }[];
  asOf: string;
  until: string;
  algorithm: string;
  fallback: boolean;
  configured: boolean;
  tasks: PlanTask[];
  risks: Risk[];
  blocks: {
    assignmentId: string;
    part: number;
    start: string;
    end: string;
    date?: string;
    slot?: number;
  }[];
}
let staged: { identity: string; lessons: RecognizedLesson[] } | undefined;
/** 识别结果仅供当前身份跨页面读取一次。 */
export function stageTimetable(lessons: RecognizedLesson[]) {
  staged = { identity: token(), lessons };
}
/** 取走并清除临时识别结果，身份不匹配时返回空。 */
export function takeTimetable() {
  const current = staged;
  staged = undefined;
  return current?.identity === token() ? current.lessons : undefined;
}

export type TimeUse = 'CLASS' | 'WORK' | 'FREE';
export interface GridCell {
  date: string;
  weekday: number;
  slot: number;
  label: string;
  state: TimeUse;
  courses: string[];
  needsReview: boolean;
  manual: boolean;
  conflict: boolean;
}
export interface WeeklyGrid {
  version: number;
  planVersion: number;
  weekStart: string;
  firstWeek: string | null;
  needsWeek: boolean;
  cells: GridCell[];
}

const gridsInFlight = new Map<string, Promise<WeeklyGrid>>();
const plansInFlight = new Map<string, Promise<Plan>>();

export function getPlanningGrid(week = '') {
  const key = token() + ':' + week;
  const running = gridsInFlight.get(key);
  if (running) return running;
  const request = get<WeeklyGrid>('/planning/grid' + (week ? '?week=' + encodeURIComponent(week) : ''))
    .finally(() => gridsInFlight.delete(key));
  gridsInFlight.set(key, request);
  return request;
}

export function getPlanningPreview() {
  return get<Plan | null>('/planning/preview');
}

export function rebuildPlanning(consent = false) {
  const key = token() + ':' + consent;
  const running = plansInFlight.get(key);
  if (running) return running;
  const request = post<Plan>('/ai/planning/plan', { consent }).finally(() => plansInFlight.delete(key));
  plansInFlight.set(key, request);
  return request;
}
