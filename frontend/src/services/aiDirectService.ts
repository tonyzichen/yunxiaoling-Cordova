/** @description 直连用户配置 OpenAI 兼容大模型的 AI 助手服务（无本地假引擎，严格要求配置 API Key）。 */
import { ApiError, uid } from '../api/error';
import type {
  AiResult,
  AssignmentDecision,
  AssignmentMatch,
  AssistantIntent,
  AssistantReceipt,
  AssistantTurn,
  Course,
  CourseDraft,
  CourseImportCandidate,
  CourseImportExtraction,
  Draft,
  QueryResult,
  SubmissionMethod,
} from '../api/types';
import { isNetworkOnline } from '../native/device';
import { nativeHttpPostJson } from '../native/yunxiaolingPlugin';
import { dateKey } from '../utils/time';
import { getAiSettings } from './aiSettingsService';
import {
  createAssignment,
  fetchAllUserTasks,
  updateAssignment,
} from './assignmentService';
import {
  createCourse,
  importCoursesBatch,
  listAllActiveCourses,
} from './courseService';

const VALID_METHODS: SubmissionMethod[] = [
  'XUETANG',
  'RAIN_CLASSROOM',
  'EMAIL',
  'PAPER',
  'IN_PERSON',
  'OTHER',
];

// 本地临时图片缓存（仅内存保存 Base64 Data URL，避免上传到任何远端服务器）
const localImages = new Map<string, string>();
export function storeLocalImage(dataUrl: string): { imageId: string } {
  const imageId = uid('img');
  localImages.set(imageId, dataUrl);
  // 限制最多保留最近 12 张图片避免内存占用
  if (localImages.size > 12) {
    const oldest = localImages.keys().next().value;
    if (oldest) localImages.delete(oldest);
  }
  return { imageId };
}

export function getLocalImage(imageId: string): string | undefined {
  return localImages.get(imageId);
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;
}

interface AssistantSessionState {
  sessionId: string;
  userId: string;
  version: number;
  pendingIntent: AssistantIntent | null;
  draftId: string | null;
  data: AssistantTurn['data'];
  history: { role: 'user' | 'assistant'; content: string }[];
}

const sessions = new Map<string, AssistantSessionState>();

function normalizeMethod(raw: unknown): SubmissionMethod {
  const v = String(raw || 'OTHER').toUpperCase();
  return (VALID_METHODS as string[]).includes(v) ? (v as SubmissionMethod) : 'OTHER';
}

function normalizeIsoDate(raw: unknown): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  const withTz = Date.parse(trimmed.replace(' ', 'T') + (trimmed.includes('+') ? '' : '+08:00'));
  return Number.isFinite(withTz) ? new Date(withTz).toISOString() : null;
}

function extractJsonObject<T>(raw: string): T {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  const candidate = first >= 0 && last > first ? cleaned.slice(first, last + 1) : cleaned;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    throw new ApiError('AI_PARSE_ERROR', '大模型返回的内容格式无法解析，请重试或换用支持 JSON 输出的模型');
  }
}

async function callConfiguredLlm(
  userId: string,
  messages: ChatMessage[],
  options: { vision?: boolean; temperature?: number; timeoutMs?: number } = {},
): Promise<string> {
  const cfg = await getAiSettings(userId);
  if (!cfg.configured || !cfg.apiKey) {
    throw new ApiError(
      'AI_NOT_CONFIGURED',
      '尚未配置大模型 API Key，请前往「我的 → AI 模型设置」填写你的 API Key 后使用 AI 助手。',
    );
  }
  if (!isNetworkOnline()) {
    throw new ApiError('NETWORK_ERROR', '当前设备离线，调用大模型 API 需要网络连接');
  }

  if (options.vision) {
    const visionModel = (cfg.visionModel || '').trim();
    const isDeepSeekTextOnly =
      cfg.baseUrl.toLowerCase().includes('deepseek') &&
      (!visionModel || visionModel === cfg.chatModel);
    if (!visionModel || isDeepSeekTextOnly) {
      throw new ApiError(
        'AI_VISION_UNSUPPORTED',
        '当前服务商未配置视觉模型，无法识别图片。请到「我的 → AI 模型设置」改用通义千问 (DashScope) 或 OpenAI 等支持图片的模型。',
      );
    }
  }
  const model = options.vision ? cfg.visionModel : cfg.chatModel;
  const endpoint = cfg.baseUrl.endsWith('/chat/completions')
    ? cfg.baseUrl
    : `${cfg.baseUrl}/chat/completions`;

  const response = await nativeHttpPostJson({
    url: endpoint,
    headers: { Authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({
      model,
      messages,
      temperature: options.temperature ?? 0.2,
    }),
    timeoutMs: options.timeoutMs ?? (options.vision ? 150000 : 65000),
  });

  if (response.status < 200 || response.status >= 300) {
    let detail = `HTTP ${response.status}`;
    try {
      const parsed = JSON.parse(response.body);
      detail = parsed?.error?.message || parsed?.message || detail;
    } catch {
      // 忽略非 JSON 错误
    }
    throw new ApiError('AI_REQUEST_FAILED', `大模型接口调用失败（${detail}），请检查 API Key 与模型配置`);
  }

  let parsed: { choices?: { message?: { content?: string } }[] };
  try {
    parsed = JSON.parse(response.body);
  } catch {
    throw new ApiError('AI_REQUEST_FAILED', '大模型返回了非法的响应体');
  }

  const content = parsed?.choices?.[0]?.message?.content;
  if (!content || typeof content !== 'string') {
    throw new ApiError('AI_EMPTY_RESPONSE', '大模型未返回有效内容，请重试');
  }
  return content;
}

function matchCourseId(courses: Course[], courseHint?: string | null, preferredId?: string | null): string | null {
  if (preferredId && courses.some((c) => c.id === preferredId)) return preferredId;
  if (!courseHint) return null;
  const needle = courseHint.trim().toLowerCase();
  const exact = courses.find((c) => c.name.trim().toLowerCase() === needle);
  if (exact) return exact.id;
  const partial = courses.find(
    (c) => c.name.toLowerCase().includes(needle) || needle.includes(c.name.toLowerCase()),
  );
  return partial?.id || null;
}

/** 通知文字或图片提取作业草稿（/ai/assignment-extractions）。 */
export async function extractAssignmentDirect(
  userId: string,
  input: { mode?: string; sourceText?: string; imageId?: string; referenceDate?: string },
): Promise<AiResult> {
  const courses = await listAllActiveCourses(userId);
  const courseListText = courses.map((c) => `${c.id} | ${c.name}（老师:${c.teacherName || '未填'}）`).join('\n');
  const refDate = input.referenceDate || dateKey(Date.now());
  const isImage = input.mode === 'IMAGE' || !!input.imageId;

  const systemPrompt = `你是高校作业信息提取助手「云小铃」。请从用户提供的作业通知文字或截图中提取作业草稿，只输出严格 JSON（不要 Markdown 包裹）：
{
  "title": "作业标题",
  "courseNameHint": "课程名或null",
  "courseId": "若匹配下面已有课程则填对应id，否则null",
  "description": "作业具体要求与说明",
  "dueAt": "ISO8601带+08:00时区时间，例如 2026-12-08T23:59:00+08:00，无法判断填null",
  "submissionMethod": "XUETANG|RAIN_CLASSROOM|EMAIL|PAPER|IN_PERSON|OTHER",
  "sourceEvidence": ["原文关键句1", "原文关键句2"],
  "needsReview": ["需人工核对的字段名如 dueAt / courseId"],
  "sourceText": "识别出的通知原文"
}
当前参考日期（北京时间）：${refDate}
用户已有课程列表：
${courseListText || '（暂无课程）'}`;

  let userContent: ChatMessage['content'];
  if (isImage) {
    const dataUrl = input.imageId ? getLocalImage(input.imageId) : undefined;
    if (!dataUrl) throw new ApiError('IMAGE_NOT_FOUND', '未找到已选图片，请重新选择图片');
    userContent = [
      { type: 'text', text: '请识别这张作业通知图片中的所有作业要求，并按要求输出 JSON。' },
      { type: 'image_url', image_url: { url: dataUrl } },
    ];
  } else {
    if (!input.sourceText?.trim()) throw new ApiError('INVALID_INPUT', '请输入需要识别的作业通知文字');
    userContent = input.sourceText.trim();
  }

  const raw = await callConfiguredLlm(
    userId,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ],
    { vision: isImage },
  );

  const parsed = extractJsonObject<{
    title?: string;
    courseNameHint?: string | null;
    courseId?: string | null;
    description?: string | null;
    dueAt?: string | null;
    submissionMethod?: string;
    sourceEvidence?: string[];
    needsReview?: string[];
    sourceText?: string | null;
  }>(raw);

  const matchedCourseId = matchCourseId(courses, parsed.courseNameHint, parsed.courseId);
  const dueAt = normalizeIsoDate(parsed.dueAt);
  const needsReview = Array.isArray(parsed.needsReview) ? [...parsed.needsReview] : [];
  if (!matchedCourseId && !needsReview.includes('courseId')) needsReview.push('courseId');
  if (!dueAt && !needsReview.includes('dueAt')) needsReview.push('dueAt');

  const draft: Draft = {
    courseId: matchedCourseId,
    title: (parsed.title || '待核对作业').trim(),
    description: parsed.description?.trim() || null,
    dueAt,
    submissionMethod: normalizeMethod(parsed.submissionMethod),
    sourceType: isImage ? 'IMAGE' : 'TEXT',
    sourceText: parsed.sourceText || input.sourceText || null,
  };

  return {
    draft,
    courseNameHint: parsed.courseNameHint || null,
    courseName: courses.find((c) => c.id === matchedCourseId)?.name || null,
    needsReview,
    sourceEvidence: Array.isArray(parsed.sourceEvidence) ? parsed.sourceEvidence : [],
    traceId: uid('tr'),
    extractionId: uid('ext'),
    sourceText: draft.sourceText,
    sourceType: draft.sourceType,
  };
}

/** 课表图片识别课程列表（/ai/course-extractions）。 */
export async function extractCoursesFromImageDirect(
  userId: string,
  input: { imageId?: string },
): Promise<CourseImportExtraction> {
  const dataUrl = input.imageId ? getLocalImage(input.imageId) : undefined;
  if (!dataUrl) throw new ApiError('IMAGE_NOT_FOUND', '未找到已选课表图片，请重新上传');

  const existingCourses = await listAllActiveCourses(userId);
  const existingNames = new Set(existingCourses.map((c) => c.name.trim().toLowerCase()));

  const systemPrompt = `你是高校课表视觉识别助手。请从课表图片中识别所有课程，只输出严格 JSON：
{
  "courses": [
    { "name": "课程名", "teacherName": "教师名或null", "description": "上课时间地点简要备注或null", "sourceText": "原图文字" }
  ]
}`;

  const raw = await callConfiguredLlm(
    userId,
    [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: [
          { type: 'text', text: '请识别这张课程表中的所有课程名称、任课教师和上课信息，按 JSON 输出。' },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ],
    { vision: true },
  );

  const parsed = extractJsonObject<{
    courses?: { name?: string; teacherName?: string | null; description?: string | null; sourceText?: string | null }[];
  }>(raw);

  const seen = new Set<string>();
  const candidates: CourseImportCandidate[] = [];
  for (const item of parsed.courses || []) {
    const name = (item.name || '').trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const exists = existingNames.has(name.toLowerCase());
    candidates.push({
      name,
      teacherName: item.teacherName?.trim() || null,
      description: item.description?.trim() || null,
      sourceText: item.sourceText || null,
      incompleteName: name.length < 2,
      needsReview: name.length < 2,
      matchStatus: exists ? 'EXISTING' : 'NEW',
    });
  }

  return {
    courses: candidates,
    existingCourses: existingCourses.map((c) => ({
      id: c.id,
      name: c.name,
      teacherName: c.teacherName,
      status: c.status,
    })),
    extractionId: uid('cext'),
    traceId: uid('tr'),
  };
}

/** 基于本地 SQLite 真实作业快照的 RAG 问答查询。 */
export async function queryAssignmentsWithLlm(
  userId: string,
  question: string,
): Promise<QueryResult> {
  const nowIso = new Date().toISOString();
  const tasks = await fetchAllUserTasks(userId);
  const courses = await listAllActiveCourses(userId);

  const snapshot = tasks.map((t) => ({
    id: t.id,
    title: t.title,
    courseName: t.courseName,
    dueAt: t.dueAt,
    submissionMethod: t.submissionMethod,
    completionStatus: t.completionStatus,
    isPending: t.isPending,
    isDueSoon: t.isDueSoon,
    isNearDeadline: t.isNearDeadline,
    isExpired: t.isExpired,
    description: (t.description || '').slice(0, 120),
  }));

  const systemPrompt = `你是校园作业查询助手「云小铃」。请严格根据下面的真实本地 SQLite 作业数据回答用户问题，禁止编造不存在的作业！只返回严格 JSON：
{
  "reply": "清晰简洁的中文回答（如无匹配作业请如实说明）",
  "matchedAssignmentIds": ["相关作业id1", "相关作业id2"]
}
当前时间（UTC）：${nowIso}（北京时间日期：${dateKey(Date.now())}）
真实作业列表 JSON：
${JSON.stringify(snapshot)}`;

  const raw = await callConfiguredLlm(userId, [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: question },
  ]);

  const parsed = extractJsonObject<{ reply?: string; matchedAssignmentIds?: string[] }>(raw);
  const idSet = new Set((parsed.matchedAssignmentIds || []).map(String));
  const matched = tasks.filter((t) => idSet.has(t.id));

  return {
    reply: (parsed.reply || '已为你查询当前作业列表。').trim(),
    references: matched.map((t) => ({
      assignmentId: t.id,
      courseId: t.courseId,
      title: t.title,
      courseName: t.courseName,
      courseColor: t.courseColor,
      dueAt: t.dueAt || '',
      submissionMethod: t.submissionMethod || 'OTHER',
      updatedAt: t.updatedAt,
      isDueSoon: t.isDueSoon,
      isNearDeadline: t.isNearDeadline,
      description: t.description || undefined,
      completionStatus: t.completionStatus,
      completedAt: t.completedAt,
      isExpired: t.isExpired,
      isArchived: t.isArchived,
      isPending: t.isPending,
      canHandle: t.canHandle,
      asOf: nowIso,
      sourceType: t.sourceType,
    })),
    asOf: nowIso,
    windowFrom: null,
    windowTo: null,
    traceId: uid('tr'),
    total: matched.length,
    truncated: false,
    route: 'HYBRID',
    resultType: matched.length ? 'ANSWERED' : 'NO_RESULTS',
    courseCandidates: courses.map((c) => ({ id: c.id, name: c.name, teacherName: c.teacherName })),
    query: { scope: 'ALL' },
  };
}

/** 统一小助手对话编排（/ai/assistant）。 */
export async function handleAssistantTurn(
  userId: string,
  body: Record<string, unknown>,
): Promise<AssistantTurn> {
  const action = String(body.action || 'MESSAGE');
  const sessionId = String(body.sessionId || uid('sess'));
  let state = sessions.get(sessionId);
  if (!state || state.userId !== userId) {
    state = {
      sessionId,
      userId,
      version: 1,
      pendingIntent: null,
      draftId: null,
      data: null,
      history: [],
    };
    sessions.set(sessionId, state);
  }
  const expiresAt = new Date(Date.now() + 20 * 60_000).toISOString();

  if (action === 'DISCARD') {
    state.pendingIntent = null;
    state.draftId = null;
    state.data = null;
    state.version++;
    return {
      sessionId,
      intent: 'UNKNOWN',
      pendingIntent: null,
      status: 'CLARIFY',
      reply: '已取消当前草稿，你可以继续向我提问或发送新指令。',
      draftId: null,
      version: state.version,
      expiresAt,
      data: null,
    };
  }

  if (action === 'REVIEW' && state.data) {
    state.version++;
    if (body.draft && typeof body.draft === 'object') {
      state.data = { ...state.data, draft: { ...(state.data.draft || {}), ...(body.draft as Draft) } };
    }
    if (body.course && typeof body.course === 'object') {
      state.data = { ...state.data, fields: body.course as CourseDraft };
    }
    if (Array.isArray(body.courses)) {
      state.data = { ...state.data, courses: body.courses as CourseImportCandidate[] };
    }
    return {
      sessionId,
      intent: state.pendingIntent || 'CREATE_ASSIGNMENT',
      pendingIntent: state.pendingIntent,
      status: 'READY',
      reply: '修改已更新，确认无误后点击下方按钮保存。',
      draftId: state.draftId,
      version: state.version,
      expiresAt,
      data: state.data,
    };
  }

  if (action === 'IMAGE') {
    const imageId = String(body.imageId || '');
    const purpose = body.purpose as AssistantIntent | undefined;
    if (purpose === 'IMPORT_TIMETABLE') {
      const extracted = await extractCoursesFromImageDirect(userId, { imageId });
      state.pendingIntent = 'IMPORT_TIMETABLE';
      state.draftId = uid('dr');
      state.version++;
      state.data = extracted;
      return {
        sessionId,
        intent: 'IMPORT_TIMETABLE',
        pendingIntent: 'IMPORT_TIMETABLE',
        status: 'READY',
        reply: extracted.courses.length
          ? `已从课表图片中识别出 ${extracted.courses.length} 门课程，请核对后点击确认导入。`
          : '未能从图片中识别到清晰的课程信息，请尝试更清晰的课表截图。',
        draftId: state.draftId,
        version: state.version,
        expiresAt,
        data: extracted,
      };
    }

    const extracted = await extractAssignmentDirect(userId, {
      mode: 'IMAGE',
      imageId,
      referenceDate: String(body.referenceDate || dateKey(Date.now())),
    });
    state.pendingIntent = 'CREATE_ASSIGNMENT';
    state.draftId = uid('dr');
    state.version++;
    state.data = extracted;
    return {
      sessionId,
      intent: 'CREATE_ASSIGNMENT',
      pendingIntent: 'CREATE_ASSIGNMENT',
      status: extracted.needsReview.length ? 'NEEDS_REVIEW' : 'READY',
      reply: `已从图片识别出作业草稿《${extracted.draft.title}》，请核对课程与截止时间后确认保存。`,
      draftId: state.draftId,
      version: state.version,
      expiresAt,
      data: extracted,
    };
  }

  // 默认 MESSAGE 文本/语音转写指令
  const text = String(body.text || body.message || '').trim();
  if (!text) throw new ApiError('INVALID_INPUT', '请输入内容后再发送');

  const courses = await listAllActiveCourses(userId);
  const courseList = courses.map((c) => `${c.id}: ${c.name}（老师:${c.teacherName || '无'}）`).join('\n');
  const today = dateKey(Date.now());

  const systemPrompt = `你是高校学习助手「云小铃」的意图编排器。请根据用户消息判断意图并输出严格 JSON（不要 Markdown 包裹）：
{
  "intent": "CREATE_ASSIGNMENT" | "CREATE_COURSE" | "QUERY_ASSIGNMENTS" | "IMPORT_TIMETABLE" | "UNKNOWN",
  "reply": "简明友好的中文回复",
  "assignment": {
    "title": "作业标题",
    "courseId": "匹配到的课程id或null",
    "courseNameHint": "课程名提示或null",
    "description": "作业说明",
    "dueAt": "ISO8601含+08:00时间或null",
    "submissionMethod": "XUETANG|RAIN_CLASSROOM|EMAIL|PAPER|IN_PERSON|OTHER"
  },
  "course": {
    "name": "课程名或null",
    "teacherName": "任课老师或null",
    "description": "课程说明或null",
    "defaultSubmissionMethod": "XUETANG|RAIN_CLASSROOM|EMAIL|PAPER|IN_PERSON|OTHER"
  }
}
今天日期（北京时间）：${today}
用户已有课程：
${courseList || '（暂无课程）'}
规则：
- 用户询问有哪些作业、截止时间、作业要求 → QUERY_ASSIGNMENTS
- 用户要记录/添加/新建某项作业 → CREATE_ASSIGNMENT，并在 assignment 中填好字段
- 用户要新建/创建某门课程 → CREATE_COURSE，并在 course 中填好字段
- 用户说要导入课表图片 → IMPORT_TIMETABLE`;

  const recentHistory: ChatMessage[] = state.history.slice(-4).map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const raw = await callConfiguredLlm(userId, [
    { role: 'system', content: systemPrompt },
    ...recentHistory,
    { role: 'user', content: text },
  ]);

  const parsed = extractJsonObject<{
    intent?: string;
    reply?: string;
    assignment?: {
      title?: string;
      courseId?: string | null;
      courseNameHint?: string | null;
      description?: string | null;
      dueAt?: string | null;
      submissionMethod?: string;
    };
    course?: {
      name?: string | null;
      teacherName?: string | null;
      description?: string | null;
      defaultSubmissionMethod?: string;
    };
  }>(raw);

  state.history.push({ role: 'user', content: text });
  state.version++;

  const intent = parsed.intent as AssistantIntent | 'UNKNOWN';
  if (intent === 'QUERY_ASSIGNMENTS') {
    const queryResult = await queryAssignmentsWithLlm(userId, text);
    state.history.push({ role: 'assistant', content: queryResult.reply });
    state.pendingIntent = null;
    state.draftId = null;
    state.data = null;
    return {
      sessionId,
      intent: 'QUERY_ASSIGNMENTS',
      pendingIntent: null,
      status: 'QUERY_RESULT',
      reply: queryResult.reply,
      draftId: null,
      version: state.version,
      expiresAt,
      data: null,
      query: queryResult,
    };
  }

  if (intent === 'IMPORT_TIMETABLE') {
    state.pendingIntent = 'IMPORT_TIMETABLE';
    state.draftId = null;
    state.data = null;
    return {
      sessionId,
      intent: 'IMPORT_TIMETABLE',
      pendingIntent: 'IMPORT_TIMETABLE',
      status: 'ASK_IMAGE',
      reply: parsed.reply || '请点击下方图片按钮拍照或上传你的课程表截图，我来帮你批量识别导入。',
      draftId: null,
      version: state.version,
      expiresAt,
      data: null,
    };
  }

  if (intent === 'CREATE_COURSE' && parsed.course?.name) {
    const fields: CourseDraft = {
      name: parsed.course.name.trim(),
      teacherName: parsed.course.teacherName?.trim() || null,
      description: parsed.course.description?.trim() || null,
      allowJoin: false,
      defaultSubmissionMethod: normalizeMethod(parsed.course.defaultSubmissionMethod),
    };
    state.pendingIntent = 'CREATE_COURSE';
    state.draftId = uid('dr');
    state.data = { fields, readyForReview: true };
    const reply = parsed.reply || `已为你整理课程草稿「${fields.name}」，确认后即可保存到本地课程表。`;
    state.history.push({ role: 'assistant', content: reply });
    return {
      sessionId,
      intent: 'CREATE_COURSE',
      pendingIntent: 'CREATE_COURSE',
      status: 'READY',
      reply,
      draftId: state.draftId,
      version: state.version,
      expiresAt,
      data: state.data,
    };
  }

  if (intent === 'CREATE_ASSIGNMENT' && parsed.assignment) {
    const a = parsed.assignment;
    const matchedCourseId = matchCourseId(
      courses,
      a.courseNameHint,
      a.courseId || (typeof body.courseId === 'string' ? body.courseId : null),
    );
    const dueAt = normalizeIsoDate(a.dueAt);
    const needsReview: string[] = [];
    if (!matchedCourseId) needsReview.push('courseId');
    if (!dueAt) needsReview.push('dueAt');

    const draft: Draft = {
      courseId: matchedCourseId,
      title: (a.title || text.slice(0, 24)).trim(),
      description: a.description?.trim() || null,
      dueAt,
      submissionMethod: normalizeMethod(a.submissionMethod),
      sourceType: body.voice ? 'VOICE' : 'CHAT_CREATE',
      sourceText: text,
    };
    state.pendingIntent = 'CREATE_ASSIGNMENT';
    state.draftId = uid('dr');
    state.data = {
      draft,
      courseNameHint: a.courseNameHint || null,
      courseName: courses.find((c) => c.id === matchedCourseId)?.name || null,
      needsReview,
      sourceEvidence: [text],
      traceId: uid('tr'),
      sourceText: text,
      sourceType: draft.sourceType,
    };
    const reply =
      parsed.reply ||
      `已生成作业草稿《${draft.title}》，请核对课程与截止时间后点击确认保存。`;
    state.history.push({ role: 'assistant', content: reply });
    return {
      sessionId,
      intent: 'CREATE_ASSIGNMENT',
      pendingIntent: 'CREATE_ASSIGNMENT',
      status: needsReview.length ? 'NEEDS_REVIEW' : 'READY',
      reply,
      draftId: state.draftId,
      version: state.version,
      expiresAt,
      data: state.data,
    };
  }

  const reply =
    parsed.reply ||
    '我可以帮你记作业（文字/语音/截图）、创建课程、导入课表图片或查询近期未完成作业，请直接告诉我需求。';
  state.history.push({ role: 'assistant', content: reply });
  return {
    sessionId,
    intent: 'UNKNOWN',
    pendingIntent: null,
    status: 'CLARIFY',
    reply,
    draftId: null,
    version: state.version,
    expiresAt,
    data: null,
  };
}

/** 确认小助手草稿并正式写入 SQLite（/ai/assistant/confirm）。 */
export async function confirmAssistantTurn(
  userId: string,
  body: Record<string, unknown>,
): Promise<AssistantReceipt> {
  const sessionId = String(body.sessionId || '');
  const state = sessions.get(sessionId);
  if (!state || state.userId !== userId || !state.pendingIntent || !state.data) {
    throw new ApiError('CONVERSATION_EXPIRED', '当前草稿已过期，请重新发送');
  }

  const intent = state.pendingIntent;
  if (intent === 'CREATE_COURSE') {
    const fields = state.data.fields;
    if (!fields?.name) throw new ApiError('INVALID_INPUT', '请先填写课程名称');
    const created = await createCourse(userId, {
      name: fields.name,
      teacherName: fields.teacherName,
      description: fields.description,
      defaultSubmissionMethod: fields.defaultSubmissionMethod,
    });
    state.pendingIntent = null;
    state.draftId = null;
    state.data = null;
    return { intent, result: created as AssistantReceipt['result'] };
  }

  if (intent === 'IMPORT_TIMETABLE') {
    const list = (state.data.courses || []) as (CourseImportCandidate & {
      selected?: boolean;
      allowDuplicate?: boolean;
    })[];
    const chosen = list.filter((c) => c.selected !== false);
    const res = await importCoursesBatch(userId, chosen);
    state.pendingIntent = null;
    state.draftId = null;
    state.data = null;
    return { intent, result: res as AssistantReceipt['result'] };
  }

  const draft = state.data.draft;
  if (!draft) throw new ApiError('INVALID_INPUT', '缺少作业草稿内容');
  const decision = body.decision as AssignmentDecision | undefined;
  const est = typeof body.estimatedMinutes === 'number' ? body.estimatedMinutes : draft.estimatedMinutes;

  const saved =
    decision?.type === 'CHANGE'
      ? await updateAssignment(userId, decision.targetAssignmentId, {
          ...draft,
          estimatedMinutes: est,
        })
      : await createAssignment(userId, { ...draft, estimatedMinutes: est });

  state.pendingIntent = null;
  state.draftId = null;
  state.data = null;
  return { intent: 'CREATE_ASSIGNMENT', result: saved as AssistantReceipt['result'] };
}

/** 兼容旧版 /ai/chat（对话创建与查询页面）。 */
export async function handleLegacyAiChat(
  userId: string,
  body: { mode?: string; message?: string; courseId?: string },
): Promise<AiResult | QueryResult> {
  const mode = String(body.mode || 'QUERY_PENDING');
  const message = String(body.message || '').trim();
  if (!message) throw new ApiError('INVALID_INPUT', '请输入内容');

  if (mode === 'QUERY_PENDING' || mode === 'QUERY') {
    return queryAssignmentsWithLlm(userId, message);
  }
  const turn = await handleAssistantTurn(userId, {
    action: 'MESSAGE',
    text: message,
    courseId: body.courseId,
  });
  return {
    draft: turn.data?.draft || {
      courseId: body.courseId || null,
      title: message.slice(0, 24),
      description: null,
      dueAt: null,
      submissionMethod: 'OTHER',
    },
    needsReview: turn.data?.needsReview || [],
    sourceEvidence: turn.data?.sourceEvidence || [message],
    traceId: uid('tr'),
    reply: turn.reply,
    conversationId: turn.sessionId,
  };
}

/** 本地重复作业与变更检测（/ai/assignment-matches）。 */
export async function matchLocalAssignment(
  userId: string,
  body: { courseId?: string | null; title?: string; dueAt?: string | null; description?: string | null; submissionMethod?: string | null },
): Promise<AssignmentMatch> {
  if (!body.courseId || !body.title?.trim()) {
    return { kind: 'NEW', method: 'RULE', differences: [], degraded: false };
  }
  const tasks = await fetchAllUserTasks(userId);
  const needle = body.title.trim().toLowerCase();
  const sameCourse = tasks.filter((t) => t.courseId === body.courseId && !t.isArchived);
  const candidate = sameCourse.find(
    (t) =>
      t.title.trim().toLowerCase() === needle ||
      t.title.toLowerCase().includes(needle) ||
      needle.includes(t.title.toLowerCase()),
  );
  if (!candidate) {
    return { kind: 'NEW', method: 'RULE', differences: [], degraded: false };
  }

  const diffs: AssignmentMatch['differences'] = [];
  if (candidate.title !== body.title.trim()) {
    diffs.push({ field: 'title', before: candidate.title, after: body.title.trim() });
  }
  if (body.dueAt && candidate.dueAt && Date.parse(body.dueAt) !== Date.parse(candidate.dueAt)) {
    diffs.push({ field: 'dueAt', before: candidate.dueAt, after: body.dueAt });
  }
  if (body.description && candidate.description !== body.description) {
    diffs.push({ field: 'description', before: candidate.description || null, after: body.description });
  }

  return {
    kind: diffs.length ? 'CHANGE' : 'DUPLICATE',
    method: 'RULE',
    candidate: {
      id: candidate.id,
      title: candidate.title,
      version: candidate.version,
      visibility: 'PERSONAL',
      dueAt: candidate.dueAt || '',
    },
    differences: diffs,
    degraded: false,
  };
}
