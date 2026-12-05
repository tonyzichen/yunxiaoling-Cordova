/** @description 在 tab 页切换时传递作业列表筛选条件。 */
export const assignmentTabs = [
  ['ALL', '全部'],
  ['NOT_COMPLETED', '未完成'],
  ['COMPLETED', '已完成'],
  ['DUE_SOON', '三天内'],
  ['NEAR_DEADLINE', '一天内'],
] as const;

export type AssignmentStatus = (typeof assignmentTabs)[number][0];

interface AssignmentNavigation {
  status: AssignmentStatus;
  courseId: string;
  history: boolean;
}

// 与自定义底部导航栏共用此键，每次导航只消费一次。
const navigationKey = 'yxl.assignment-navigation';

/** 暂存 tab 页导航筛选条件，供作业列表消费。 */
export function queueAssignmentNavigation(query: string) {
  const values: Record<string, string> = {};
  for (const part of query.split('&')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    values[decodeURIComponent(part.slice(0, separator))] = decodeURIComponent(
      part.slice(separator + 1),
    );
  }
  const pending: AssignmentNavigation = {
    status: assignmentTabs.find(([value]) => value === values.status)?.[0] || 'ALL',
    courseId: values.courseId || '',
    history: values.view === 'HISTORY',
  };
  uni.setStorageSync(navigationKey, pending);
}

/** 读取并清除一次性导航条件。 */
export function takeAssignmentNavigation() {
  const next = uni.getStorageSync(navigationKey) as AssignmentNavigation | '';
  uni.removeStorageSync(navigationKey);
  return next || null;
}
