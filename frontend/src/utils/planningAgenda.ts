/** @description 将规划时间块转换为日程展示数据。 */
import type { Plan, PlanTask } from '../api/planning';
import { dateKey } from './time';

export const planningSlotNames = [
  '上午第一段',
  '上午第二段',
  '下午第一段',
  '下午第二段',
  '晚上第一段',
  '晚上第二段',
];

export interface PlanningPlacement {
  key: string;
  date: string;
  slotLabel: string;
  task: PlanTask;
  minutes: number;
  start: number;
}

/** 同一时段内同一作业的学习片段合并展示，时长不包含休息时间。 */
export function planningPlacements(plan: Plan): PlanningPlacement[] {
  const tasks = new Map(plan.tasks.map((task) => [String(task.assignmentId), task]));
  const groups = new Map<string, PlanningPlacement>();
  for (const block of plan.blocks) {
    const task = tasks.get(String(block.assignmentId));
    const start = Date.parse(block.start);
    const minutes = (Date.parse(block.end) - start) / 60000;
    if (!task || !Number.isFinite(start) || !Number.isFinite(minutes) || minutes <= 0) continue;
    const date = dateKey(block.start);
    const slotLabel = planningSlotNames[block.slot ?? -1];
    const key = `${date}/${slotLabel || block.start}/${task.assignmentId}`;
    const current = groups.get(key);
    if (current) {
      current.minutes += minutes;
      current.start = Math.min(current.start, start);
    } else {
      groups.set(key, { key, date, slotLabel: slotLabel || '作业时段', task, minutes, start });
    }
  }
  return [...groups.values()].sort((a, b) => a.start - b.start);
}

/** 按北京时间生成从基准日开始的 14 天日程。 */
export function planningAgenda(asOf: string, placements: PlanningPlacement[]) {
  // 按北京时间的日期生成未来 14 天，避免设备时区改变日程归属。
  const today = Date.parse(dateKey(asOf) + 'T00:00:00+08:00');
  return Array.from({ length: 14 }, (_, index) => {
    const date = dateKey(today + index * 86400000);
    const weekday = '日一二三四五六'[new Date(date + 'T00:00:00Z').getUTCDay()];
    const items = placements.filter((item) => item.date === date);
    return {
      date,
      label: index === 0 ? '今天' : index === 1 ? '明天' : '周' + weekday,
      dateLabel: `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`,
      items,
      taskCount: new Set(items.map((item) => String(item.task.assignmentId))).size,
      minutes: Math.round(items.reduce((total, item) => total + item.minutes, 0)),
    };
  });
}

/** 返回未来 14 天中最早有安排的三个日期。 */
export function upcomingPlanningDays(plan: Plan) {
  return planningAgenda(plan.asOf, planningPlacements(plan))
    .filter((day) => day.items.length > 0)
    .slice(0, 3);
}
