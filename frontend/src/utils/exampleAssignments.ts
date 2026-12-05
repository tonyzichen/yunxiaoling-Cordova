/** @description 为访客生成只读的示例课程与作业。 */
import type { Agenda, Course, Task } from '../api/types';
import { dateKey } from './time';

const dayMs = 86400000;
const subjects = {
  math: { name: '数学', teacher: '数学老师', color: '#287bff' },
  english: { name: '英语', teacher: '英语老师', color: '#07927c' },
  science: { name: '科学', teacher: '科学老师', color: '#8663de' },
  literature: { name: '语文', teacher: '语文老师', color: '#be681f' },
  geography: { name: '地理', teacher: '地理老师', color: '#2b7b5e' },
  art: { name: '美术', teacher: '美术老师', color: '#ad4971' },
} as const;
const examples = [
  {
    id: 'math',
    subject: 'math',
    title: '完成二次函数练习',
    description: '完成练习册第 18 页第 1–4 题，并为最后一题画出函数图像。',
    method: 'PAPER',
    days: 0,
  },
  {
    id: 'english',
    subject: 'english',
    title: '撰写英文读书笔记',
    description: '用 80–100 个英文单词概括故事，并写一句自己的感想。',
    method: 'XUETANG',
    days: 2,
  },
  {
    id: 'science',
    subject: 'science',
    title: '整理植物观察记录',
    description: '记录一株植物三天的变化，并为其中一天补一张观察图。',
    method: 'PAPER',
    days: 5,
  },
  {
    id: 'literature',
    subject: 'literature',
    title: '摘录课文中的三个句子',
    description: '抄写三个喜欢的句子，并分别写一句摘录理由。',
    method: 'PAPER',
    days: 1,
    completed: true,
  },
  {
    id: 'map',
    subject: 'geography',
    title: '标注地图上的主要河流',
    description: '在空白地图上标出三条主要河流和它们的流向。',
    method: 'PAPER',
    days: 1,
  },
  {
    id: 'words',
    subject: 'english',
    title: '整理本单元生词卡',
    description: '选择八个生词，每张卡片包含词义和一个例句。',
    method: 'IN_PERSON',
    days: 4,
    completed: true,
  },
  {
    id: 'read',
    subject: 'literature',
    title: '准备课前朗读',
    description: '选一段课文，标记停顿并练习两遍。',
    method: 'IN_PERSON',
    days: 3,
  },
  {
    id: 'survey',
    subject: 'math',
    title: '绘制一周阅读时间统计图',
    description: '整理七天的阅读时间，用折线图展示变化。',
    method: 'XUETANG',
    days: 7,
  },
  {
    id: 'sketch',
    subject: 'art',
    title: '完成一张静物速写',
    description: '选择两个日常物品，用铅笔表现它们的轮廓和明暗。',
    method: 'PAPER',
    nextMonthDay: 3,
  },
  {
    id: 'experiment',
    subject: 'science',
    title: '整理光影实验报告',
    description: '写下实验步骤，附上两组观察记录和你的结论。',
    method: 'EMAIL',
    nextMonthDay: 9,
  },
] as const;

/** 生成不能执行真实业务操作的示例课程。 */
export function exampleCourses(): Course[] {
  return Object.entries(subjects).map(([subject, { name, teacher, color }]) => ({
    id: 'example-' + subject + '-course',
    name,
    color,
    teacherName: teacher,
    defaultSubmissionMethod: null,
    allowJoin: false,
    everShareable: false,
    status: 'ACTIVE',
    version: 1,
    myRole: 'OWNER',
    memberCount: 1,
    myMemberVersion: 1,
    pendingCount: examples.filter((task) => task.subject === subject && !('completed' in task))
      .length,
    assignmentAction: 'SAVE',
    permissions: {
      canCreate: false,
      canEdit: false,
      canInvite: false,
      canReview: false,
      canManageMembers: false,
      canArchive: false,
      canRestore: false,
      canDelete: false,
      canTransfer: false,
      canLeave: false,
    },
  }));
}

/** 以当前时间生成访客示例作业及截止状态。 */
export function exampleAssignments(now = Date.now()): (Task & { dueAt: string })[] {
  const asOf = new Date(now).toISOString();
  const [year, month] = dateKey(now).split('-').map(Number);
  return examples
    .map((example): Task & { dueAt: string } => {
      const subject = subjects[example.subject];
      const day =
        'nextMonthDay' in example
          ? dateKey(Date.UTC(year, month, example.nextMonthDay))
          : dateKey(now + example.days * dayMs);
      const due = Date.parse(day + 'T23:59:59.999+08:00');
      const remaining = due - now;
      const isPending = !('completed' in example);
      const id = 'example-' + example.id;
      return {
        id,
        assignmentId: id,
        title: example.title,
        courseId: 'example-' + example.subject + '-course',
        courseName: subject.name,
        courseColor: subject.color,
        teacherName: subject.teacher,
        description: example.description,
        submissionMethod: example.method,
        dueAt: new Date(due).toISOString(),
        version: 1,
        visibility: 'PERSONAL',
        completionStatus: isPending ? 'NOT_COMPLETED' : 'COMPLETED',
        completedAt: isPending ? null : asOf,
        isExpired: false,
        isArchived: false,
        isPending,
        isDueSoon: isPending && remaining <= 3 * dayMs,
        isNearDeadline: isPending && remaining <= dayMs,
        canHandle: false,
        canEdit: false,
        asOf,
        updatedAt: asOf,
      };
    })
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
}

/** 按日期范围返回访客示例待办。 */
export function exampleAgenda(from: string, to: string, now = Date.now()): Agenda {
  const items = exampleAssignments(now)
    .filter((task) => task.isPending)
    .map((task) => ({ ...task, date: dateKey(task.dueAt) }))
    .filter(({ date }) => date >= from && date <= to);
  return { items, assignmentCount: items.length, asOf: new Date(now).toISOString(), from, to };
}
