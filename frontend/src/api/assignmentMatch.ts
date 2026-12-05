/** @description 作业相似检查与变更决策。 */
import { post } from './client';
import type { AssignmentDecision, AssignmentMatch, Draft, MatchField } from './types';

export const verifiedDuplicate: AssignmentMatch = {
  kind: 'DUPLICATE',
  method: 'RULE',
  differences: [],
  degraded: false,
};
/** 检查课程内相似作业，授权决定由调用方提供。 */
export function requestAssignmentMatch(draft: Draft, consent: boolean, notice?: string) {
  return post<AssignmentMatch>('/ai/assignment-matches', {
    courseId: draft.courseId,
    title: draft.title,
    description: draft.description,
    dueAt: draft.dueAt,
    submissionMethod: draft.submissionMethod,
    notice: notice?.slice(0, 3000),
    consent,
  });
}
/** 携带候选版本以检测并发修改；课程成员对共享作业提交提案。 */
export function makeChange(
  match: AssignmentMatch,
  fields: MatchField[],
  isMember: boolean,
): AssignmentDecision {
  if (!match.candidate) throw new Error('请先选择一项可更新的作业');
  return {
    type: 'CHANGE',
    targetAssignmentId: String(match.candidate.id),
    baseAssignmentVersion: match.candidate.version,
    fields,
    expectedAction: isMember && match.candidate.visibility === 'COURSE' ? 'PROPOSE' : 'UPDATE',
    evidence: match.evidence,
  };
}
