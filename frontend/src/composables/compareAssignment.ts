import type { Draft } from '../api/types';
import { requestAssignmentMatch } from '../api/assignmentMatch';
import { confirm } from './usePage';

export async function compareDraft(draft: Draft, notice?: string) {
  const consent = await confirm(
    '是否使用云端模型比较草稿和当前课程内你有权查看的候选作业？取消时仍会在服务器本地检查。',
    '检查相似作业',
  );
  return requestAssignmentMatch(draft, consent, notice);
}
