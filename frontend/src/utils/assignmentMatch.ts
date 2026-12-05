import { methodLabels, type MatchField, type SubmissionMethod } from '../api/types';
import { stamp } from './time';

export const fieldLabels: Record<MatchField, string> = {
  title: '作业名称',
  description: '作业说明',
  dueAt: '截止时间',
  submissionMethod: '提交方式',
};
/** 按字段类型格式化作业变更值。 */
export function formatChange(field: MatchField, value: string | null) {
  if (!value) return '未填写';
  if (field === 'dueAt') return stamp(value);
  if (field === 'submissionMethod') return methodLabels[value as SubmissionMethod] || value;
  return value;
}
