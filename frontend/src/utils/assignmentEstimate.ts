/** @description 校验作业估时并构造估时字段。 */
export const estimateMinutesHint = '请输入 10～720 分钟，且为 10 的整数倍';

/** 允许留空自动估时，非空值须为 10 至 720 分钟且为 10 的倍数。 */
export function validEstimateInput(value: string): boolean {
  if (value.trim() === '') return true;
  const minutes = Number(value);
  return /^\d+$/.test(value.trim()) && minutes >= 10 && minutes <= 720 && minutes % 10 === 0;
}

/** 将留空输入转换为自动估时请求。 */
export function assignmentEstimateFields(value: string) {
  const estimatedMinutes = value.trim() === '' ? null : Number(value);
  return { estimatedMinutes, autoEstimate: estimatedMinutes === null };
}
