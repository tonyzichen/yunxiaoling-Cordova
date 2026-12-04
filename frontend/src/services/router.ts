/** @description 本地业务路由分发器：将全部客户端路径映射到 SQLite 本地服务与直连大模型服务。 */
import { ApiError } from '../api/error';
import type { Draft, SubmissionMethod } from '../api/types';
import {
  deleteLocalAccount,
  getCurrentUser,
  loginDemoAccount,
  loginLocalAccount,
  registerLocalAccount,
  resetCurrentDemoData,
  resolveUserIdFromToken,
  updateNickname,
} from './authService';
import {
  createCourse,
  deleteCourse,
  getCourse,
  importCoursesBatch,
  listCourses,
  setCourseStatus,
  updateCourse,
} from './courseService';
import {
  completeAssignment,
  createAssignment,
  deleteAssignment,
  getAgenda,
  getAssignment,
  getAssignmentChanges,
  getCalendarMonth,
  getDashboard,
  listAssignments,
  reopenAssignment,
  updateAssignment,
} from './assignmentService';
import {
  getReminderSettings,
  getUnreadCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  saveReminderSettings,
} from './notificationService';
import {
  adjustPlanTask,
  getPlanPreview,
  getWeeklyGrid,
  rebuildLocalPlan,
  savePersonalEstimate,
  updateWeeklyGrid,
} from './planningService';
import {
  getAiSettings,
  saveAiSettings,
  testAiSettingsConnection,
} from './aiSettingsService';
import {
  confirmAssistantTurn,
  extractAssignmentDirect,
  extractCoursesFromImageDirect,
  handleAssistantTurn,
  handleLegacyAiChat,
  matchLocalAssignment,
} from './aiDirectService';

function parsePathAndQuery(rawPath: string): { pathname: string; query: Record<string, string> } {
  const [pathname, search = ''] = rawPath.split('?');
  const query: Record<string, string> = {};
  if (search) {
    for (const pair of search.split('&')) {
      const [k, v = ''] = pair.split('=');
      if (k) query[decodeURIComponent(k)] = decodeURIComponent(v);
    }
  }
  return { pathname, query };
}

export async function dispatchLocalRequest<T>(
  rawPath: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  accessToken: string,
  data?: unknown,
): Promise<T> {
  const { pathname, query } = parsePathAndQuery(rawPath);
  const body = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;

  // 公开认证路由（无需已登录令牌）
  if (pathname === '/auth/login' && method === 'POST') {
    return (await loginLocalAccount(String(body.username || ''), String(body.password || ''))) as T;
  }
  if (pathname === '/auth/register' && method === 'POST') {
    return (await registerLocalAccount(
      String(body.username || ''),
      String(body.password || ''),
      body.nickname ? String(body.nickname) : undefined,
      Boolean(body.withDemoData),
    )) as T;
  }
  if (pathname === '/auth/demo-login' && method === 'POST') {
    return (await loginDemoAccount()) as T;
  }

  // 以下路由需要当前本地用户身份
  const userId = resolveUserIdFromToken(accessToken);

  // 账号与资料
  if (pathname === '/auth/me' && method === 'GET') return (await getCurrentUser(userId)) as T;
  if (pathname === '/auth/logout' && method === 'POST') return { ok: true } as T;
  if (pathname === '/profile' && method === 'PUT') {
    return (await updateNickname(userId, String(body.nickname || ''))) as T;
  }
  if (pathname === '/profile/account-deletion-preview' && method === 'GET') {
    return { transferRequired: [] } as T;
  }
  if (pathname === '/profile/account' && method === 'DELETE') {
    await deleteLocalAccount(userId);
    return { deleted: true } as T;
  }
  if (pathname === '/profile/reset-demo' && method === 'POST') {
    return (await resetCurrentDemoData(userId)) as T;
  }

  // 首页统计
  if (pathname === '/dashboard' && method === 'GET') return (await getDashboard(userId)) as T;

  // 课程
  if (pathname === '/courses' && method === 'GET') {
    return (await listCourses(userId, {
      status: query.status,
      page: query.page ? Number(query.page) : 1,
      pageSize: query.pageSize ? Number(query.pageSize) : 30,
    })) as T;
  }
  if (pathname === '/courses' && method === 'POST') {
    return (await createCourse(userId, {
      name: String(body.name || ''),
      teacherName: body.teacherName as string | null,
      description: body.description as string | null,
      defaultSubmissionMethod: body.defaultSubmissionMethod as SubmissionMethod | null,
    })) as T;
  }
  if (pathname === '/courses/import' && method === 'POST') {
    const items = Array.isArray(body.courses) ? body.courses : [];
    return (await importCoursesBatch(
      userId,
      items as { name: string; teacherName?: string | null; description?: string | null; allowDuplicate?: boolean }[],
    )) as T;
  }

  let match = pathname.match(/^\/courses\/([^/]+)\/(archive|restore)$/);
  if (match && method === 'POST') {
    return (await setCourseStatus(
      userId,
      decodeURIComponent(match[1]),
      match[2] === 'restore' ? 'ACTIVE' : 'ARCHIVED',
    )) as T;
  }

  match = pathname.match(/^\/courses\/([^/]+)$/);
  if (match) {
    const courseId = decodeURIComponent(match[1]);
    if (method === 'GET') return (await getCourse(userId, courseId)) as T;
    if (method === 'PUT') return (await updateCourse(userId, courseId, body as Record<string, never>)) as T;
    if (method === 'DELETE') return (await deleteCourse(userId, courseId)) as T;
  }

  // 作业
  if (pathname === '/assignments/agenda' && method === 'GET') return (await getAgenda(userId)) as T;
  if (pathname === '/assignments/calendar' && method === 'GET') {
    return (await getCalendarMonth(userId, query.month || '')) as T;
  }
  if (pathname === '/assignments' && method === 'GET') {
    return (await listAssignments(userId, {
      page: query.page ? Number(query.page) : 1,
      pageSize: query.pageSize ? Number(query.pageSize) : 30,
      status: query.status,
      courseId: query.courseId,
      view: query.view,
    })) as T;
  }
  if (pathname === '/assignments' && method === 'POST') {
    return (await createAssignment(userId, body as unknown as Draft)) as T;
  }

  match = pathname.match(/^\/assignments\/([^/]+)\/(complete|reopen|changes)$/);
  if (match) {
    const assignmentId = decodeURIComponent(match[1]);
    if (match[2] === 'complete' && method === 'POST') return (await completeAssignment(userId, assignmentId)) as T;
    if (match[2] === 'reopen' && method === 'POST') return (await reopenAssignment(userId, assignmentId)) as T;
    if (match[2] === 'changes' && method === 'GET') return (await getAssignmentChanges(userId, assignmentId)) as T;
  }

  match = pathname.match(/^\/assignments\/([^/]+)$/);
  if (match) {
    const assignmentId = decodeURIComponent(match[1]);
    if (method === 'GET') return (await getAssignment(userId, assignmentId)) as T;
    if (method === 'PUT') return (await updateAssignment(userId, assignmentId, body as Partial<Draft>)) as T;
    if (method === 'DELETE') return (await deleteAssignment(userId, assignmentId)) as T;
  }

  // 提醒与通知
  if (pathname === '/settings/reminders' && method === 'GET') return (await getReminderSettings(userId)) as T;
  if (pathname === '/settings/reminders' && method === 'PUT') return (await saveReminderSettings(userId, body)) as T;
  if (pathname === '/notifications/unread-count' && method === 'GET') return (await getUnreadCount(userId)) as T;
  if (pathname === '/notifications/read-all' && method === 'POST') return (await markAllNotificationsRead(userId)) as T;
  if (pathname === '/notifications' && method === 'GET') {
    return (await listNotifications(userId, {
      page: query.page ? Number(query.page) : 1,
      pageSize: query.pageSize ? Number(query.pageSize) : 30,
      kind: query.kind,
    })) as T;
  }
  match = pathname.match(/^\/notifications\/([^/]+)\/read$/);
  if (match && method === 'POST') {
    return (await markNotificationRead(userId, decodeURIComponent(match[1]))) as T;
  }

  // 规划与课表网格
  if (pathname === '/planning/grid' && method === 'GET') return (await getWeeklyGrid(userId, query.week)) as T;
  if (pathname === '/planning/grid' && method === 'PUT') return (await updateWeeklyGrid(userId, body)) as T;
  if (pathname === '/planning/preview' && method === 'GET') return (await getPlanPreview(userId)) as T;
  if (pathname === '/ai/planning/plan' && method === 'POST') return (await rebuildLocalPlan(userId)) as T;

  match = pathname.match(/^\/planning\/estimates\/([^/]+)$/);
  if (match && method === 'PUT') {
    return (await savePersonalEstimate(userId, decodeURIComponent(match[1]), Number(body.minutes || 60))) as T;
  }
  match = pathname.match(/^\/planning\/tasks\/([^/]+)$/);
  if (match && method === 'POST') {
    return (await adjustPlanTask(userId, decodeURIComponent(match[1]), body)) as T;
  }

  // AI 模型配置
  if (pathname === '/settings/ai' && method === 'GET') return (await getAiSettings(userId)) as T;
  if (pathname === '/settings/ai' && method === 'PUT') return (await saveAiSettings(userId, body)) as T;
  if (pathname === '/settings/ai/test' && method === 'POST') {
    return (await testAiSettingsConnection({
      baseUrl: String(body.baseUrl || ''),
      apiKey: String(body.apiKey || ''),
      chatModel: String(body.chatModel || ''),
    })) as T;
  }

  // AI 助手（直连用户配置 API Key）
  if (pathname === '/ai/assistant/mode' && method === 'GET') return { mode: 'FULL' } as T;
  if (pathname === '/ai/assistant' && method === 'POST') return (await handleAssistantTurn(userId, body)) as T;
  if (pathname === '/ai/assistant/confirm' && method === 'POST') {
    return (await confirmAssistantTurn(userId, body)) as T;
  }
  if (pathname === '/ai/assignment-extractions' && method === 'POST') {
    return (await extractAssignmentDirect(userId, body)) as T;
  }
  if (pathname === '/ai/course-extractions' && method === 'POST') {
    return (await extractCoursesFromImageDirect(userId, body)) as T;
  }
  if (pathname === '/ai/chat' && method === 'POST') {
    return (await handleLegacyAiChat(userId, body)) as T;
  }
  if (pathname === '/ai/assignment-matches' && method === 'POST') {
    return (await matchLocalAssignment(userId, body)) as T;
  }
  match = pathname.match(/^\/ai\/assignment-changes\/([^/]+)$/);
  if (match && method === 'POST') {
    return (await updateAssignment(userId, decodeURIComponent(match[1]), body as Partial<Draft>)) as T;
  }

  throw new ApiError('NOT_FOUND', `本地接口未定义: ${method} ${pathname}`);
}
