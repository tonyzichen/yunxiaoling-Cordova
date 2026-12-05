/** @description 小程序与服务端共享的业务数据契约。 */
import type { RecognizedLesson } from './planning';

export interface User {
  id: string;
  nickname: string;
  avatarUrl?: string;
  status: string;
}
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  asOf?: string;
}
export type AssignmentAction = 'SAVE' | 'PUBLISH' | 'PROPOSE' | 'READ_ONLY';
export interface CourseImportCandidate {
  name: string;
  teacherName: string | null;
  description: string | null;
  sourceText: string | null;
  incompleteName: boolean;
  needsReview: boolean;
  matchStatus: 'NEW' | 'EXISTING' | 'ARCHIVED' | 'POSSIBLE' | 'INCOMPLETE' | 'REVIEW';
}
export interface CourseImportExtraction {
  courses: CourseImportCandidate[];
  timetableLessons?: RecognizedLesson[];
  planningImport?: { saved: boolean; needsReview: boolean; needsWeek: boolean };
  existingCourses: Pick<Course, 'id' | 'name' | 'teacherName' | 'status'>[];
  extractionId: string;
  traceId: string;
}
export interface CourseImportResult {
  createdCount: number;
  skippedCount: number;
  created: { id: string; name: string }[];
  skipped: { name: string; reason: string }[];
}
export interface Course {
  id: string;
  name: string;
  color: string;
  teacherName?: string;
  description?: string;
  defaultSubmissionMethod: SubmissionMethod | null;
  allowJoin: boolean;
  everShareable: boolean;
  systemPurpose?: 'ASSIGNMENT_IMPORT' | null;
  status: 'ACTIVE' | 'ARCHIVED';
  version: number;
  myRole: 'OWNER' | 'ADMIN' | 'MEMBER';
  memberCount: number;
  myMemberVersion: number;
  pendingCount: number;
  assignmentAction: AssignmentAction;
  permissions: {
    canCreate: boolean;
    canEdit: boolean;
    canInvite: boolean;
    canSetAllowJoin?: boolean;
    canShareCourse?: boolean;
    canViewMiniProgramCode?: boolean;
    canReview: boolean;
    canManageMembers: boolean;
    canArchive: boolean;
    canRestore: boolean;
    canDelete: boolean;
    canTransfer: boolean;
    canLeave: boolean;
  };
}
export type SubmissionMethod =
  | 'XUETANG'
  | 'RAIN_CLASSROOM'
  | 'EMAIL'
  | 'PAPER'
  | 'IN_PERSON'
  | 'OTHER';
export const methodLabels: Record<SubmissionMethod, string> = {
  XUETANG: '学习通',
  RAIN_CLASSROOM: '雨课堂',
  EMAIL: '电子邮箱',
  PAPER: '纸质',
  IN_PERSON: '现场',
  OTHER: '其他',
};
export interface Draft {
  courseId: string | null;
  title: string;
  description: string | null;
  dueAt: string | null;
  submissionMethod: SubmissionMethod | null;
  estimatedMinutes?: number | null;
  autoEstimate?: boolean;
  expectedVersion?: number;
  expectedAction?: AssignmentAction;
  extractionId?: string;
  sourceText?: string | null;
  sourceType?: 'FORM' | 'TEXT' | 'IMAGE' | 'CHAT_CREATE' | 'VOICE' | 'BACKFILL';
}
export interface Task extends Draft {
  id: string;
  assignmentId: string;
  courseId: string;
  courseName: string;
  courseColor: string;
  teacherName?: string;
  version: number;
  visibility: 'PERSONAL' | 'COURSE';
  completionStatus: 'NOT_COMPLETED' | 'COMPLETED';
  completedAt: string | null;
  isExpired: boolean;
  isArchived: boolean;
  isPending: boolean;
  isDueSoon: boolean;
  isNearDeadline: boolean;
  canHandle: boolean;
  canEdit: boolean;
  canShare?: boolean;
  asOf: string;
  updatedAt: string;
  estimateState?: 'PENDING' | 'READY' | 'REFERENCE' | null;
}
export interface SaveResult extends Partial<Task> {
  id: string;
  resultType: 'SAVED' | 'PUBLISHED' | 'PENDING_REVIEW' | 'UPDATED';
  proposalId?: string;
}
export interface Notice {
  id: string;
  title: string;
  body: string;
  kind: string;
  readAt: string | null;
  assignmentId?: string;
  courseId?: string;
  createdAt: string;
}
export interface Reference {
  assignmentId: string;
  title: string;
  courseName: string;
  courseColor: string;
  dueAt: string;
  submissionMethod: SubmissionMethod;
  updatedAt: string;
  isDueSoon: boolean;
  isNearDeadline: boolean;
}
export interface AiCandidate {
  index?: number;
  draft: Draft;
  courseNameHint?: string | null;
  sourceEvidence: string[];
  needsReview: string[];
}
export interface AiResult {
  localRequestKey?: string;
  candidates?: AiCandidate[];
  candidateSessionId?: string;
  draft: Draft;
  courseName?: string | null;
  courseNameHint?: string | null;
  courseTeacherName?: string | null;
  needsReview: string[];
  sourceEvidence: string[];
  traceId: string;
  extractionId?: string;
  followUpQuestion?: string;
  reply?: string;
  explanation?: string;
  conversationId?: string;
  references?: Reference[];
  asOf?: string;
  windowFrom?: string;
  windowTo?: string;
  sourceText?: string | null;
  sourceType?: Draft['sourceType'];
}
export interface Agenda {
  items: (Task & { date: string })[];
  assignmentCount: number;
  asOf: string;
  from: string;
  to: string;
}
export interface Proposal {
  id: string;
  title: string;
  status: string;
  draft: Draft;
  version: number;
  proposalType?: 'CREATE' | 'CHANGE';
  targetAssignmentId?: string;
  baseAssignmentVersion?: number;
  differences?: Difference[];
  evidence?: string;
  reviewNote?: string;
  reviewHistory?: {
    decision: string;
    note: string;
    reviewedAt: string;
    version: number;
    payload: Draft;
  }[];
  canEdit: boolean;
  canReview: boolean;
  proposerName: string;
  createdAt: string;
  publishedAssignmentId?: string;
}

export interface QueryResult {
  reply: string;
  explanation?: string;
  references: (Reference & {
    courseId: string;
    description?: string;
    completionStatus: Task['completionStatus'];
    completedAt: string | null;
    isExpired: boolean;
    isArchived: boolean;
    isPending: boolean;
    canHandle: boolean;
    asOf: string;
    sourceType?: Draft['sourceType'];
    sourceEvidence?: { field: 'title' | 'description' | 'sourceText'; quote: string }[];
    answer?: string;
  })[];
  asOf: string;
  windowFrom: string | null;
  windowTo: string | null;
  traceId: string;
  total: number | null;
  truncated: boolean;
  route: 'SQL' | 'RAG' | 'HYBRID' | 'CLARIFY' | 'UNSUPPORTED';
  resultType: 'ANSWERED' | 'NEEDS_CLARIFICATION' | 'OUT_OF_SCOPE' | 'NO_RESULTS' | 'NO_EVIDENCE';
  courseCandidates: Pick<Course, 'id' | 'name' | 'teacherName'>[];
  query: { scope: 'ALL' | 'CURRENT' | 'PENDING' | 'HISTORY' };
}

export type AssistantIntent =
  | 'CREATE_COURSE'
  | 'IMPORT_TIMETABLE'
  | 'CREATE_ASSIGNMENT'
  | 'QUERY_ASSIGNMENTS';
export interface CourseDraft {
  name: string | null;
  teacherName: string | null;
  description: string | null;
  allowJoin: boolean;
  defaultSubmissionMethod: SubmissionMethod | null;
}
export interface AssistantTurn {
  sessionId: string;
  intent: AssistantIntent | 'UNKNOWN' | 'MULTIPLE';
  pendingIntent: AssistantIntent | null;
  status:
    | 'READY'
    | 'CLARIFY'
    | 'NEEDS_REVIEW'
    | 'SWITCH_REQUIRED'
    | 'ASK_IMAGE'
    | 'IMAGE_TYPE_REQUIRED'
    | 'CANDIDATES'
    | 'QUERY_RESULT';
  reply: string;
  draftId: string | null;
  version: number;
  expiresAt: string;
  data:
    | (Partial<AiResult> &
        Partial<CourseImportExtraction> & {
          fields?: CourseDraft;
          readyForReview?: boolean;
          nextQuestion?: string | null;
          duplicates?: { id: string; name: string; teacherName?: string }[];
        })
    | null;
  query?: QueryResult;
}
export interface AssistantReceipt {
  intent: AssistantIntent;
  result: SaveResult & Course & CourseImportResult;
  next?: AssistantTurn;
}

export type MatchField = 'title' | 'description' | 'dueAt' | 'submissionMethod';
export interface Difference {
  field: MatchField;
  before: string | null;
  after: string;
}
export interface AssignmentMatch {
  kind: 'NEW' | 'DUPLICATE' | 'CHANGE' | 'SIMILAR' | 'UNCERTAIN';
  method: string;
  candidate?: {
    id: string;
    title: string;
    version: number;
    visibility: 'COURSE' | 'PERSONAL';
    dueAt: string;
  };
  differences: Difference[];
  evidence?: string;
  degraded: boolean;
}
export type AssignmentDecision =
  | { type: 'CREATE'; allowDuplicate: boolean }
  | {
      type: 'CHANGE';
      targetAssignmentId: string;
      baseAssignmentVersion: number;
      fields: MatchField[];
      expectedAction: 'PROPOSE' | 'UPDATE';
      evidence?: string;
    };
