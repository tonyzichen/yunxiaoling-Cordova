<script setup lang="ts">
import { listCourseOptions } from '../api/courses';
import { computed, nextTick, ref } from 'vue';
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app';
import { get, uploadImage, idempotencyKey, token } from '../api/client';
import type { AiSettings } from '../services/aiSettingsService';
import type {
  AssistantIntent,
  AssistantReceipt,
  QueryResult,
  Course,
  CourseDraft,
  CourseImportCandidate,
  Draft,
} from '../api/types';
import { methodLabels } from '../api/types';
import { useAssistant } from './stores/assistant';
import { useAppMode } from '../stores/appMode';
import { go, confirm, stamp, requireLogin } from '../composables/usePage';
import AppNavigation from '../components/AppNavigation.vue';
import DemoStatus from '../components/DemoStatus.vue';
import AssignmentEditor from '../components/AssignmentEditor.vue';
import EstimateInput from '../components/EstimateInput.vue';
import { assignmentEstimateFields, estimateMinutesHint, validEstimateInput } from '../utils/assignmentEstimate';
import AssignmentMatchReview from '../components/AssignmentMatchReview.vue';
import AssistantMessage from './components/AssistantMessage.vue';
import AssistantComposer from './components/AssistantComposer.vue';
import type { VoiceTouchEvent } from './composables/useVoiceInput';
import { useAssistantConversation } from './composables/useAssistantConversation';
import { useAssistantConfirmation } from './composables/useAssistantConfirmation';
import { makeChange } from '../api/assignmentMatch';
import type { AssignmentMatch, MatchField } from '../api/types';
import { compareDraft } from '../composables/compareAssignment';
import { dateKey } from '../utils/time';
import { useVoiceInput } from './composables/useVoiceInput';
import { exceedsTextInputLimit, textInputLimitMessage } from './utils/textInput';
import { pickImageAsDataUrl } from '../native/camera';

// #ifdef H5
import webBackground from './static/art/background.png';
// #endif
let assistantBackground = '/pages-ai/static/art/background.png';
// #ifdef H5
assistantBackground = webBackground;
// #endif

const store = useAssistant();
const appMode = useAppMode();
const aiSettings = ref<AiSettings>();
const showFullAssistant = computed(() => appMode.fullMode || (!!store.confirmation && !!token()));

async function refreshAiStatus() {
  if (!token()) {
    aiSettings.value = undefined;
    return;
  }
  try {
    aiSettings.value = await get<AiSettings>('/settings/ai');
  } catch {
    aiSettings.value = undefined;
  }
}
onShow(() => {
  void refreshAiStatus();
});
const courses = ref<Course[]>([]),
  error = ref(''),
  loadingText = ref(''),
  focused = ref(false);
const scrollPosition = ref(0),
  keyboard = ref(0),
  voiceMode = ref(false),
  choosing = ref(false);
const imageReferenceDate = ref(dateKey(Date.now()));
const pendingImage = ref(''),
  imagePurpose = ref<AssistantIntent | null>(null);
const imageTypeRequired = ref(false);
const editing = ref(false),
  courseForm = ref<CourseDraft>(),
  duplicateConfirmed = ref(false);
const assignmentMatch = ref<AssignmentMatch>();
const importItems = ref<(CourseImportCandidate & { selected: boolean; allowDuplicate: boolean })[]>(
  [],
);
let active = true,
  disposed = false,
  generation = 0;
let hydratedVersion = '';
let estimateDraftId: string | null | undefined;
const estimateText = ref('');
let assistantModeRequest = 0;
let scrollTimer: ReturnType<typeof setTimeout> | undefined;
let scrollQueued = false;
let scrollGeneration = 0;
const current = computed(() => store.current);
const data = computed(() => current.value?.data);
const locked = computed(() => store.busy || !!store.confirmation);
const pending = computed(() => !!current.value?.draftId && !!data.value);
const labels: Record<string, string> = {
  CREATE_COURSE: '创建课程',
  IMPORT_TIMETABLE: '导入课程表',
  CREATE_ASSIGNMENT: '创建作业',
  QUERY_ASSIGNMENTS: '查询作业',
};
const MESSAGE_BATCH = 30;
const messageCount = ref(MESSAGE_BATCH);
const visibleMessages = computed(() => store.messages.slice(-messageCount.value));
const welcomeMessage = {
  id: 'welcome',
  role: 'assistant' as const,
  text: '你好！我是云小铃 👋\n可以直接说“创建数据结构课程”，或问“明天有哪些作业？”\n可以在下方上传 QQ、微信群聊截图，也可以直接用语音和我交互。',
};
const cards = [
  {
    key: '/pages-ai/planned',
    title: '导入课程',
    copy: '上传课表图片，识别后导入',
    icon: 'calendar',
    tone: 'blue',
  },
  {
    key: '/pages-ai/input?mode=IMAGE',
    title: '创建作业',
    copy: '上传作业通知图片，识别后创建',
    icon: 'edit-outline',
    tone: 'blue',
  },
];
const voice = useVoiceInput({
  canStart: () => !locked.value && !choosing.value,
  onError(text) {
    error.value = text;
  },
  async onText(text) {
    store.input = [store.input.trim(), text].filter(Boolean).join('\n');
    if (store.input.length > 200) {
      error.value =
        '转写文字已保留。请核对后发送：作业补充每轮最多200字，查询最多2000字；长篇通知可直接文字发送。';
      voiceMode.value = false;
      return;
    }
    await send(true);
  },
});
const { phase, elapsed, active: voiceActive, canRetry } = voice;
const voiceCancelPending = ref(false);
let voiceTouchId: number | undefined;
let voiceTouchY = 0;
function startVoiceHold(e: VoiceTouchEvent) {
  if (locked.value || choosing.value || voiceActive.value) return;
  const touch = e.touches[0];
  if (!touch || !requireLogin()) return;
  voiceTouchId = touch.identifier;
  voiceTouchY = touch.clientY;
  voiceCancelPending.value = false;
  error.value = '';
  void voice.holdStart();
}
function moveVoiceHold(e: VoiceTouchEvent) {
  const touch = Array.from(e.touches).find((t) => t.identifier === voiceTouchId);
  if (touch) voiceCancelPending.value = voiceTouchY - touch.clientY > 60;
}
function endVoiceHold(e: VoiceTouchEvent) {
  if (!Array.from(e.changedTouches || []).some((t) => t.identifier === voiceTouchId)) return;
  voiceTouchId = undefined;
  if (voiceCancelPending.value) voice.cancel();
  else voice.holdEnd();
  voiceCancelPending.value = false;
}
function cancelVoiceHold() {
  voiceTouchId = undefined;
  voiceCancelPending.value = false;
  voice.cancel();
}
const disabled = computed(() => locked.value || voiceActive.value || choosing.value);
const assignmentCourse = computed(() =>
  courses.value.find((c) => c.id === data.value?.draft?.courseId),
);
const canDirectConfirm = computed(() => {
  if (!data.value || locked.value) return false;
  if (current.value?.pendingIntent === 'CREATE_COURSE') return !!data.value.readyForReview;
  const d = data.value.draft;
  return (
    !!d?.courseId &&
    !!d.title?.trim() &&
    !!d.dueAt &&
    !!d.submissionMethod &&
    !data.value.needsReview?.length &&
    !data.value.followUpQuestion
  );
});
const methodKeys = Object.keys(methodLabels) as (keyof typeof methodLabels)[];
function add(text: string, role: 'user' | 'assistant' = 'assistant') {
  store.messages.push({ id: idempotencyKey(), role, text });
  store.touch();
  scrollBottom();
}
function cancelScroll() {
  scrollGeneration++;
  scrollQueued = false;
  if (scrollTimer !== undefined) clearTimeout(scrollTimer);
  scrollTimer = undefined;
}
function scrollBottom() {
  if (!active || disposed || scrollQueued) return;
  scrollQueued = true;
  const ticket = scrollGeneration;
  nextTick(() => {
    if (ticket !== scrollGeneration) return;
    scrollQueued = false;
    scrollPosition.value += 100000;
    if (scrollTimer !== undefined) clearTimeout(scrollTimer);
    // uni-app 原生输入框和复选框可能在 Vue 更新后才完成布局，需再次滚动。
    scrollTimer = setTimeout(() => {
      scrollTimer = undefined;
      if (ticket === scrollGeneration) scrollPosition.value += 100000;
    }, 120);
  });
}
function hydrate() {
  const draftId = current.value?.draftId;
  const savedEstimate = data.value?.draft?.estimatedMinutes;
  if (draftId !== estimateDraftId || savedEstimate !== undefined) {
    estimateText.value = String(savedEstimate ?? '');
    estimateDraftId = draftId;
  }
  hydratedVersion = current.value?.draftId + ':' + current.value?.version;
  editing.value = false;
  duplicateConfirmed.value = false;
  assignmentMatch.value = undefined;
  courseForm.value = data.value?.fields ? { ...data.value.fields } : undefined;
  importItems.value = (data.value?.courses || []).map((c) => ({
    ...c,
    selected: c.matchStatus === 'NEW',
    allowDuplicate: false,
  }));
}
onLoad((options) => {
  store.resume();
  if (options?.courseId) store.courseId = String(options.courseId);
  if (
    options?.intent &&
    ['CREATE_COURSE', 'IMPORT_TIMETABLE', 'CREATE_ASSIGNMENT', 'QUERY_ASSIGNMENTS'].includes(
      options.intent,
    )
  )
    store.intentHint = options.intent as AssistantIntent;
});
function refreshFullAssistant() {
  const expired = store.resume();
  if (expired && !store.confirmation) add('上次会话已过期，请重新发送文字或选择截图开始。');
  if (hydratedVersion !== current.value?.draftId + ':' + current.value?.version) hydrate();
  void loadCourses().catch((e) => {
    if (!disposed) error.value = e.message;
  });
}
async function loadCourses() {
  const identity = token();
  const result = await listCourseOptions();
  if (!disposed && identity === token()) courses.value = result.items;
}
onShow(async () => {
  active = true;
  const identity = token();
  const request = ++assistantModeRequest;
  await appMode.refresh();
  if (!active || disposed || request !== assistantModeRequest || identity !== token()) return;
  if (showFullAssistant.value) {
    refreshFullAssistant();
  }
});
onHide(() => {
  active = false;
  cancelScroll();
  voiceTouchId = undefined;
  voiceCancelPending.value = false;
  keyboard.value = 0;
  focused.value = false;
});
onUnload(() => {
  active = false;
  disposed = true;
  generation++;
  cancelScroll();
});

async function discard() {
  if (!pending.value || locked.value) return !locked.value;
  await call({ action: 'DISCARD', ...reference() }, false);
  editing.value = false;
  return !pending.value;
}
async function guardEntry() {
  if (disabled.value) return false;
  if (!pending.value) return true;
  if (!(await confirm('当前草稿尚未保存。放弃后切换到新任务？', '切换任务'))) return false;
  return discard();
}
function reference() {
  return { draftId: current.value?.draftId, version: current.value?.version };
}
const { call, retry, cancelRetry } = useAssistantConversation(store, {
  error, loadingText, hydrate, scrollBottom,
  askForTimetableImage: () => { imagePurpose.value = 'IMPORT_TIMETABLE'; },
});
const { confirmCreate, lastSavedMessage } = useAssistantConfirmation(store, {
  error, loadingText, assignmentMatch, estimateText, reference, scrollBottom,
  enabled: () => showFullAssistant.value,
  saved: () => {
    hydrate();
    editing.value = false;
    uni.$emit('business-refresh');
    void loadCourses().catch(() => {});
  },
});
function selectCourse(candidate: NonNullable<QueryResult['courseCandidates']>[number]) {
  store.courseId = candidate.id;
  store.input = '查询' + candidate.name + '的作业';
  focused.value = true;
}
async function send(voiceInput = false) {
  if (disabled.value || !store.input.trim()) return;
  if (pendingImage.value) {
    error.value = '请先识别或取消当前预览图片，再发送文字。';
    return;
  }
  const text = store.input.trim();
  if (exceedsTextInputLimit(text)) {
    error.value = textInputLimitMessage;
    return;
  }
  if (!requireLogin()) return;
  add(text, 'user');
  loadingText.value = '正在理解你的需求…';
  const result = await call({ action: 'MESSAGE', message: text, voiceInput });
  if (result && result.status !== 'SWITCH_REQUIRED') store.input = '';
}
async function switchTask() {
  const next = store.switchRequest;
  if (!next || locked.value) return;
  if (!(await discard())) return;
  store.switchRequest = undefined;
  const r = await call({ ...next, action: next.action === 'IMAGE' ? 'IMAGE' : 'MESSAGE', requestId: idempotencyKey() });
  if (r) store.input = '';
}
async function chooseImage(purpose?: AssistantIntent, protectedEntry = false) {
  if (disabled.value) return;
  if (!protectedEntry && !(await guardEntry())) return;
  choosing.value = true;
  error.value = '';
  const ticket = ++generation;
  try {
    const path = await pickImageAsDataUrl('ask');
    if (!active || disposed || ticket !== generation) return;
    pendingImage.value = path;
    imageReferenceDate.value = dateKey(Date.now());
    imageTypeRequired.value = false;
    imagePurpose.value =
      purpose ||
      (store.intentHint === 'IMPORT_TIMETABLE' || store.intentHint === 'CREATE_ASSIGNMENT'
        ? store.intentHint
        : null);
    scrollBottom();
  } catch (e) {
    if (active && !disposed)
      error.value = e instanceof Error ? e.message : '未选择图片，可以继续输入文字';
  } finally {
    choosing.value = false;
  }
}
async function recognize() {
  if (disabled.value || !pendingImage.value || !requireLogin()) return;
  const identity = token(),
    path = pendingImage.value;
  store.busy = true;
  error.value = '';
  loadingText.value = '正在上传图片…';
  scrollBottom();
  let uploaded: { imageId: string };
  try {
    uploaded = await uploadImage(path);
    if (identity !== token() || !active || disposed) return;
  } catch (e) {
    if (identity === token()) error.value = e instanceof Error ? e.message : '上传失败，请重试';
    return;
  } finally {
    if (identity === token()) store.busy = false;
  }
  // 上传不提交业务数据；图片被识别消费后，重试时需要重新上传。
  loadingText.value = '正在识别，请稍候…';
  store.messages.push({ id: idempotencyKey(), role: 'user', text: '识别截图', image: path });
  scrollBottom();
  const result = await call({
    action: 'IMAGE',
    imageId: uploaded.imageId,
    imagePurpose: imagePurpose.value || 'AUTO',
    referenceDate: imageReferenceDate.value,
  });
  if (identity === token()) cancelRetry();
  if (result?.status === 'IMAGE_TYPE_REQUIRED') {
    imageTypeRequired.value = true;
  } else if (result && result.status !== 'SWITCH_REQUIRED') {
    pendingImage.value = '';
    imageTypeRequired.value = false;
    scrollBottom();
  }
}
function preview(path: string) {
  uni.previewImage({ urls: [path] });
}
async function selectCandidate(index: number) {
  await call({ action: 'SELECT_CANDIDATE', index, ...reference() });
}
async function saveReviewed(fields: Record<string, unknown>) {
  const reviewed = await call(
    { action: 'REVIEW', fields, duplicateConfirmed: duplicateConfirmed.value, ...reference() },
    false,
  );
  if (reviewed) {
    if (reviewed.pendingIntent === 'CREATE_ASSIGNMENT' && reviewed.data?.draft) await checkMatch(reviewed.data.draft);
    else await confirmCreate();
  }
}
async function saveAssignment(draft: Draft) {
  await saveReviewed({ ...draft });
}
async function saveCourse() {
  if (!courseForm.value?.name?.trim()) {
    error.value = '请填写课程名称';
    return;
  }
  await saveReviewed({ ...courseForm.value });
}
async function importCourses() {
  const selected = importItems.value.filter((c) => c.selected);
  if (!selected.length) {
    error.value = '请先勾选要导入的课程';
    return;
  }
  if (selected.some((c) => !c.name.trim() || c.name.includes('…') || c.name.includes('...'))) {
    error.value = '请先补全选中课程的完整名称';
    return;
  }
  await saveReviewed({
    courses: selected.map((c) => ({
      name: c.name,
      teacherName: c.teacherName,
      description: c.description,
      allowDuplicate: c.allowDuplicate,
    })),
  });
}
async function directConfirm() {
  if (store.input.trim() || pendingImage.value) {
    error.value = '请先发送或清空补充内容，再确认当前草稿';
    return;
  }
  if (current.value?.pendingIntent === 'CREATE_COURSE') {
    if (data.value?.duplicates?.length && !duplicateConfirmed.value) {
      editing.value = true;
      error.value = '已有同名课程，请核对后勾选仍然创建';
      return;
    }
    await saveCourse();
    return;
  }
  if (!canDirectConfirm.value) {
    editing.value = true;
    return;
  }
  if (current.value?.pendingIntent === 'CREATE_ASSIGNMENT' && !validEstimateInput(estimateText.value)) {
    error.value = estimateMinutesHint;
    return;
  }
  if (current.value?.pendingIntent === 'CREATE_ASSIGNMENT' && data.value?.draft) await checkMatch(data.value.draft);
  else await confirmCreate();
}
async function checkMatch(draft: Draft) {
  if (!requireLogin() || store.busy || !draft.courseId) return;
  const identity = token();
  const revision = current.value?.version;
  store.busy = true;
  error.value = '';
  loadingText.value = '正在检查课程内已有作业…';
  let match: AssignmentMatch;
  try {
    match = await compareDraft(draft, data.value?.sourceText || draft.sourceText || data.value?.sourceEvidence?.join('\n'));
  } catch {
    match = { kind: 'UNCERTAIN', method: 'RULE', differences: [], degraded: true };
  } finally {
    if (identity === token()) {
      store.busy = false;
      loadingText.value = '';
    }
  }
  if (identity !== token() || revision !== current.value?.version) return;
  if (match.kind === 'NEW' && !match.degraded) await confirmCreate({ type: 'CREATE', allowDuplicate: false });
  else {
    assignmentMatch.value = match;
    scrollBottom();
  }
}
async function updateMatched(fields: MatchField[]) {
  if (!assignmentMatch.value) return;
  const decision = makeChange(assignmentMatch.value, fields, assignmentCourse.value?.myRole === 'MEMBER');
  await confirmCreate(decision);
}
function openTimetableDraft() {
  go('/pages-assignment/study-schedule');
}
function openReceipt(receipt: AssistantReceipt) {
  const r = receipt.result;
  if (receipt.intent === 'IMPORT_TIMETABLE') go('/pages/course/list');
  else if (receipt.intent === 'CREATE_COURSE') go('/pages/course/detail?id=' + r.id);
  else go('/pages/assignment/detail?id=' + r.id + (r.resultType === 'UPDATED' ? '' : '&reminder=saved'));
}
function keyboardChange(height: number) {
  keyboard.value = height;
  scrollBottom();
}
function toggleVoice() {
  if (!disabled.value) {
    voiceMode.value = !voiceMode.value;
    focused.value = !voiceMode.value;
  }
}
</script>

<template>
  <view class="assistant-page" :style="{ paddingBottom: keyboard ? keyboard + 'px' : undefined }">
    <image
      class="assistant-background"
      :src="assistantBackground"
      mode="widthFix"
      aria-hidden="true"
    />
    <!-- 助手导航与课程范围 -->
    <view class="assistant-header">
      <AppNavigation title="AI助手" back>
        <text class="link" style="font-size: 13px" @tap="go('/pages-profile/ai-settings')">
          模型设置
        </text>
      </AppNavigation>
      <DemoStatus description="可以浏览功能，识别需登录" />
      <view
        v-if="token() && aiSettings && !aiSettings.configured"
        class="ai-key-banner"
        @tap="go('/pages-profile/ai-settings')"
      >
        <text>尚未配置大模型 API Key，点此去设置后即可对话与识图 ›</text>
      </view>
    </view>
    <view v-if="showFullAssistant && store.courseId" class="course-context">
      <text>
        当前课程：{{ courses.find((c) => c.id === store.courseId)?.name || '已选择的课程' }}
      </text>
      <button role="button" class="text-button" :disabled="disabled" @click="store.courseId = ''">
        清除范围
      </button>
    </view>
    <scroll-view
      class="conversation"
      scroll-y
      :scroll-top="scrollPosition"
      :scroll-with-animation="false"
    >
      <!-- 对话、草稿核对与确认结果 -->
      <view class="conversation-content">
        <view class="welcome-group">
          <view class="welcome-banner">
            <view class="welcome-copy">
              <text class="welcome-title">Hi~ 我是云小铃 👋</text>
              <text class="welcome-description">
                上传图片导入课表或创建作业
              </text>
            </view>
            <image class="welcome-art" src="/static/art/student.png" mode="aspectFit" />
          </view>
          <view class="quick-grid">
            <button
              role="button"
              v-for="card in cards"
              :key="card.key"
              :aria-label="card.title"
              class="quick-card"
              @click="go(card.key)"
            >
              <view class="quick-icon" :class="card.tone">
                <wd-icon :name="card.icon" size="29px" />
              </view>
              <view class="quick-copy">
                <text class="quick-title">{{ card.title }}</text>
                <text class="quick-description">{{ card.copy }}</text>
              </view>
              <view class="quick-arrow">
                <wd-icon name="arrow-right" size="12px" color="#7285aa" />
              </view>
            </button>
          </view>
        </view>
        <template v-if="showFullAssistant">
          <AssistantMessage :item="welcomeMessage" />
          <button
            v-if="visibleMessages.length < store.messages.length"
            class="pill history-button"
            @click="messageCount += MESSAGE_BATCH"
          >
            查看较早消息
          </button>
          <AssistantMessage
            v-for="item in visibleMessages"
            :key="item.id"
            :item="item"
            :reminder="lastSavedMessage === item.id"
            @image-load="item.id === store.messages[store.messages.length - 1]?.id && scrollBottom()"
            @select-course="selectCourse"
            @open-receipt="openReceipt"
          />
          <view v-if="store.switchRequest" class="task-panel">
            <text>当前草稿尚未保存</text>
            <view class="inline-options">
              <button
                role="button"
                class="pill"
                :disabled="locked"
                @click="store.switchRequest = undefined"
              >
                继续当前任务
              </button>
              <button role="button" class="pill primary" :disabled="locked" @click="switchTask">
                放弃并切换
              </button>
            </view>
          </view>
          <view v-if="pending && !store.confirmation" class="task-panel">
            <view class="panel-heading">
              <text>{{ labels[current?.pendingIntent || ''] }} · 待核对</text>
              <button role="button" class="text-button" :disabled="disabled" @click="discard">
                放弃草稿
              </button>
            </view>
            <template v-if="data?.candidates?.length">
              <text class="small">识别到多项任务，请分别选择、核对和确认。</text>
              <button
                role="button"
                v-for="(candidate, i) in data.candidates"
                :key="i"
                class="result-link"
                :disabled="disabled"
                @click="selectCandidate(candidate.index ?? i)"
              >
                {{ i + 1 }}. {{ candidate.draft.title || '待核对作业' }} ›
              </button>
            </template>
            <template v-else-if="current?.pendingIntent === 'CREATE_COURSE' && courseForm">
              <view v-if="!editing" class="field-summary">
                <text>课程名称：{{ courseForm.name || '待补充' }}</text>
                <text>授课教师：{{ courseForm.teacherName || '未填写（选填）' }}</text>
                <text>说明：{{ courseForm.description || '未填写（选填）' }}</text>
                <text>允许同学加入：{{ courseForm.allowJoin ? '允许' : '关闭，仅自己使用' }}</text>
                <text>
                  默认提交方式：{{
                    courseForm.defaultSubmissionMethod
                      ? methodLabels[courseForm.defaultSubmissionMethod]
                      : '未设置'
                  }}
                </text>
              </view>
              <view v-else class="course-form">
                <text class="field-label">课程名称 *</text>
                <input
                  v-model="courseForm.name"
                  class="form-input"
                  placeholder="填写课程名称"
                  :maxlength="100"
                />
                <text class="field-label">教师（选填）</text>
                <input
                  v-model="courseForm.teacherName"
                  class="form-input"
                  placeholder="教师姓名"
                  :maxlength="60"
                />
                <text class="field-label">说明（选填）</text>
                <textarea
                  v-model="courseForm.description"
                  class="form-input"
                  placeholder="学期、教室等说明"
                  :maxlength="4000"
                  auto-height
                />
                <view class="switch-field">
                  <text>允许同学加入</text>
                  <wd-switch v-model="courseForm.allowJoin" :disabled="disabled" />
                </view>
                <picker
                  :range="['未设置', ...methodKeys.map((k) => methodLabels[k])]"
                  @change="
                    courseForm.defaultSubmissionMethod =
                      methodKeys[Number($event.detail.value) - 1] || null
                  "
                >
                  <view class="form-input">
                    默认提交方式：{{
                      courseForm.defaultSubmissionMethod
                        ? methodLabels[courseForm.defaultSubmissionMethod]
                        : '未设置'
                    }}
                    ›
                  </view>
                </picker>
              </view>
              <view v-if="data?.duplicates?.length" class="duplicate-warning">
                <text>已有同名课程，请核对：</text>
                <text v-for="c in data.duplicates" :key="c.id">
                  {{ c.name }} · {{ c.teacherName || '教师未填' }} · #{{ c.id }}
                </text>
                <label>
                  <checkbox
                    :checked="duplicateConfirmed"
                    @click="duplicateConfirmed = !duplicateConfirmed"
                  />
                  仍然创建同名新课程
                </label>
              </view>
              <view class="inline-options">
                <button role="button" class="pill" :disabled="disabled" @click="editing = !editing">
                  {{ editing ? '收起修改' : '修改信息' }}
                </button>
                <button
                  role="button"
                  class="pill primary"
                  :disabled="disabled || (!editing && !canDirectConfirm)"
                  @click="editing ? saveCourse() : directConfirm()"
                >
                  确认创建
                </button>
              </view>
            </template>
            <template v-else-if="current?.pendingIntent === 'CREATE_ASSIGNMENT' && data?.draft">
              <AssignmentMatchReview
                v-if="assignmentMatch"
                :match="assignmentMatch"
                :busy="locked"
                :member="assignmentCourse?.myRole === 'MEMBER'"
                @create="confirmCreate({ type: 'CREATE', allowDuplicate: true })"
                @update="updateMatched"
                @view="go('/pages/assignment/detail?id=' + $event)"
                @cancel="assignmentMatch = undefined; editing = true"
              />
              <AssignmentEditor
                v-else-if="editing"
                :key="current?.version"
                :initial="{ ...data.draft, ...(validEstimateInput(estimateText) ? assignmentEstimateFields(estimateText) : {}) }"
                :courses="courses"
                :saving="locked"
                ai
                :needs-review="data.needsReview"
                :source-evidence="data.sourceEvidence"
                :source-type="data.sourceType"
                :course-name-hint="data.courseNameHint"
                @save="saveAssignment"
              />
              <template v-else>
                <view class="field-summary">
                  <text>
                    所属课程：{{ assignmentCourse?.name || data.courseNameHint || '待选择' }}
                  </text>
                  <text>作业名称：{{ data.draft.title || '待补充' }}</text>
                  <text>说明：{{ data.draft.description || '未填写' }}</text>
                  <text>截止时间：{{ data.draft.dueAt ? stamp(data.draft.dueAt) : '待补充' }}</text>
                  <text>
                    提交方式：{{
                      data.draft.submissionMethod
                        ? methodLabels[data.draft.submissionMethod]
                        : '待补充'
                    }}
                  </text>
                </view>
                <EstimateInput v-model="estimateText" :disabled="disabled" />
                <text v-if="data.needsReview?.length" class="review-warning">
                  部分信息仍需核对，请进入核对草稿。
                </text>
                <text
                  v-for="(evidence, i) in data.sourceEvidence || []"
                  :key="i"
                  class="source-evidence"
                >
                  来源：“{{ evidence }}”
                </text>
                <view class="inline-options">
                  <button role="button" class="pill" :disabled="disabled" @click="editing = true">
                    核对草稿
                  </button>
                  <button
                    role="button"
                    class="pill primary"
                    :disabled="disabled"
                    @click="directConfirm"
                  >
                    {{
                      assignmentCourse?.assignmentAction === 'PROPOSE' ? '确认提交审核' : '确认创建'
                    }}
                  </button>
                </view>
              </template>
            </template>
            <template v-else-if="current?.pendingIntent === 'IMPORT_TIMETABLE'">
              <button v-if="data?.timetableLessons?.length" class="pill primary" :disabled="disabled" @click="openTimetableDraft">
                课表已自动保存 · 查看作业时间表
              </button>
              <text class="small">
                逐项核对名称、教师与说明。重复项默认不勾选；所有课程默认关闭加入。
              </text>
              <view v-for="(course, i) in importItems" :key="i" class="import-course">
                <label class="switch-field">
                  <text>
                    课程 {{ i + 1 }} ·
                    {{ course.matchStatus === 'NEW' ? '可导入' : '请核对完整名称或重复项' }}
                  </text>
                  <checkbox
                    :checked="course.selected"
                    :disabled="disabled"
                    @click="course.selected = !course.selected"
                  />
                </label>
                <input
                  v-model="course.name"
                  class="form-input"
                  :disabled="locked"
                  placeholder="完整课程名称"
                  :maxlength="100"
                />
                <input
                  v-model="course.teacherName"
                  class="form-input"
                  :disabled="locked"
                  placeholder="教师（选填）"
                  :maxlength="60"
                />
                <textarea
                  v-model="course.description"
                  class="form-input"
                  :disabled="locked"
                  placeholder="说明（选填）"
                  :maxlength="4000"
                  auto-height
                />
                <text v-if="course.sourceText" class="small">原文：{{ course.sourceText }}</text>
                <label class="small">
                  <checkbox
                    :checked="course.allowDuplicate"
                    :disabled="disabled"
                    @click="course.allowDuplicate = !course.allowDuplicate"
                  />
                  如已有同名课程，仍然导入
                </label>
              </view>
              <button
                role="button"
                class="pill primary"
                :disabled="disabled"
                @click="importCourses"
              >
                确认导入 {{ importItems.filter((c) => c.selected).length }} 门课程
              </button>
            </template>
          </view>
          <view v-if="pendingImage" class="task-panel image-preview">
            <text class="panel-heading">本地预览 · 确认后才上传识别</text>
            <image
              :src="pendingImage"
              mode="aspectFit"
              @load="scrollBottom"
              @click="preview(pendingImage)"
            />
            <text v-if="!imagePurpose" class="small">
              {{
                imageTypeRequired
                  ? '请选择图片用途，或取消后上传更清晰的图片'
                  : '将自动判断课程表或作业通知'
              }}
            </text>
            <view v-if="imagePurpose !== 'IMPORT_TIMETABLE'" class="small">
              <text>通知日期（截图中的“今天”以此为准）</text>
              <picker
                mode="date"
                :value="imageReferenceDate"
                :disabled="disabled"
                @change="imageReferenceDate = $event.detail.value"
              >
                <view class="form-input">{{ imageReferenceDate }} · 点击修改</view>
              </picker>
              <text>默认今天；旧截图请选择原通知日期。图中明确的年月日优先。</text>
            </view>
            <view v-if="imageTypeRequired && !imagePurpose" class="inline-options">
              <button role="button" class="pill" @click="imagePurpose = 'IMPORT_TIMETABLE'">
                课程表
              </button>
              <button role="button" class="pill" @click="imagePurpose = 'CREATE_ASSIGNMENT'">
                作业通知
              </button>
            </view>
            <view class="inline-options">
              <button
                role="button"
                class="pill"
                :disabled="disabled"
                @click="
                  pendingImage = '';
                  imagePurpose = null;
                "
              >
                取消
              </button>
              <button
                role="button"
                class="pill primary"
                :disabled="disabled || (imageTypeRequired && !imagePurpose)"
                @click="recognize"
              >
                确定
              </button>
            </view>
          </view>
          <view v-if="store.busy" class="progress-note">{{ loadingText || '正在整理…' }}</view>
          <view v-if="error || (store.confirmation && !store.busy)" class="error-panel">
            <text>{{ error || '创建结果待核验，请勿重新创建。' }}</text>
            <button
              role="button"
              v-if="store.confirmation"
              class="pill primary"
              :disabled="store.busy"
              @click="confirmCreate()"
            >
              核验创建结果
            </button>
            <button
              role="button"
              v-else-if="store.retryRequest"
              class="pill"
              :disabled="disabled"
              @click="retry"
            >
              重试本次请求
            </button>
            <button
              role="button"
              v-if="canRetry"
              class="pill"
              :disabled="locked"
              @click="voice.retry"
            >
              重试语音转写
            </button>
            <button
              role="button"
              class="text-button"
              :disabled="locked"
              @click="go('/pages-assignment/editor')"
            >
              手动处理
            </button>
          </view>
          <view id="conversation-end" class="conversation-end" />
        </template>
      </view>
    </scroll-view>
    <AssistantComposer
      v-if="showFullAssistant"
      v-model:input="store.input"
      v-model:focused="focused"
      :keyboard-open="keyboard > 0"
      :voice-active="voiceActive"
      :voice-mode="voiceMode"
      :voice-cancel-pending="voiceCancelPending"
      :phase="phase"
      :elapsed="elapsed"
      :disabled="disabled"
      :locked="locked"
      :choosing="choosing"
      @voice-toggle="toggleVoice"
      @voice-start="startVoiceHold"
      @voice-move="moveVoiceHold"
      @voice-end="endVoiceHold"
      @voice-cancel="cancelVoiceHold"
      @keyboard-change="keyboardChange"
      @choose-image="chooseImage()"
      @send="send()"
    />
  </view>
</template>

<style scoped>
.assistant-page {
  position: relative;
  height: 100vh;
  height: 100dvh;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  background: #eaf5ff;
  color: #17284c;
  overflow: hidden;
}
.assistant-background {
  position: fixed;
  left: 0;
  bottom: 0;
  width: 100%;
  height: auto;
  z-index: 0;
  pointer-events: none;
}
.assistant-header,
.course-context,
.conversation {
  position: relative;
  z-index: 1;
}
.assistant-header {
  flex-shrink: 0;
  background: #eaf5ff;
}
.ai-key-banner {
  margin: 4px 16px 6px;
  padding: 8px 12px;
  border-radius: 10px;
  background: #fff4e5;
  border: 1px solid #ffd599;
  color: #a15c00;
  font-size: 13px;
  font-weight: 600;
  text-align: center;
}
.conversation {
  flex: 1;
  min-height: 0;
  height: 0;
}
.conversation-content {
  padding: 12px 15px 0;
}
.course-context {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 18px;
  font-size: 12px;
  color: #4c78a7;
}
.welcome-banner {
  position: relative;
  min-height: 135px;
  border: 1px solid #fff;
  border-radius: 22px;
  background: #f7fbffcc;
  box-shadow: 0 4px 16px #5c99d515;
  overflow: hidden;
  display: flex;
  align-items: center;
  margin-bottom: 12px;
}
.welcome-copy {
  position: relative;
  z-index: 1;
  width: 66%;
  padding: 15px 0 15px 13px;
  box-sizing: border-box;
}
.welcome-title {
  display: block;
  font-size: 22px;
  font-weight: 800;
  color: #111f46;
  letter-spacing: -0.6px;
}
.welcome-description {
  display: block;
  font-size: 12px;
  line-height: 1.8;
  color: #50678d;
  white-space: pre-line;
  margin-top: 10px;
  max-width: 210px;
}
.welcome-art {
  position: absolute;
  width: 170px;
  height: 132px;
  right: -22px;
  bottom: -4px;
  opacity: 0.98;
}
.quick-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
  margin-bottom: 18px;
}
.quick-card {
  position: relative;
  margin: 0;
  padding: 12px 6px 12px 8px;
  min-height: 90px;
  display: flex;
  align-items: center;
  gap: 4px;
  text-align: left;
  border: 1px solid #c3dfff;
  border-radius: 15px;
  background: #f9fcff;
  box-shadow: 0 3px 8px #4d96d915;
  line-height: 1.45;
  color: #17284c;
}
.quick-card::after {
  border: 0;
}
.quick-arrow {
  position: absolute;
  right: 6px;
  bottom: 12px;
  line-height: 1;
  pointer-events: none;
}
.quick-icon {
  flex-shrink: 0;
  width: 34px;
  height: 43px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  background: #e4f2ff;
  color: #2385ff;
}
.quick-icon.green {
  color: #24af64;
  background: #e8f9ee;
}
.quick-copy {
  flex: 1;
  min-width: 0;
}
.quick-title {
  display: block;
  font-weight: 750;
  font-size: 13px;
}
.quick-description {
  display: block;
  font-size: 11px;
  color: #58729b;
  margin-top: 5px;
  padding-right: 12px;
}
.small {
  font-size: 12px;
  line-height: 1.6;
  color: #6e809e;
  display: block;
}
.text-button {
  margin: 0;
  padding: 4px 0;
  color: #2677d6;
  font-size: 12px;
  background: transparent;
  border: 0;
  line-height: 1.5;
  flex-shrink: 0;
}
.text-button::after {
  border: 0;
}
.inline-options {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 12px;
}
.pill {
  font-size: 13px;
  line-height: 1.5;
  padding: 9px 13px;
  margin: 6px 0 0;
  background: #f3f8ff;
  border: 1px solid #bad8ff;
  border-radius: 22px;
  color: #1671e9;
  min-height: 37px;
  box-sizing: border-box;
}
.pill::after {
  border: 0;
}
.pill.primary {
  color: #fff;
  background: #1680ff;
  border-color: #1680ff;
}
.history-button {
  margin: 0 auto 16px;
}
.pill[disabled] {
  opacity: 0.5;
}
.task-panel {
  background: #fff;
  border: 1px solid #c9e2ff;
  border-radius: 18px;
  padding: 14px;
  margin: 0 0 16px 39px;
  font-size: 14px;
  box-shadow: 0 4px 12px #5a9dd411;
}
.panel-heading {
  font-size: 15px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  margin-bottom: 10px;
}
.field-summary {
  display: flex;
  flex-direction: column;
  gap: 7px;
  line-height: 1.7;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.source-evidence {
  display: block;
  font-size: 12px;
  color: #7889a2;
  line-height: 1.6;
  margin-top: 7px;
}
.review-warning,
.duplicate-warning {
  font-size: 12px;
  color: #9e6809;
  background: #fff8e9;
  padding: 8px;
  border-radius: 9px;
  display: block;
  margin-top: 10px;
}
.duplicate-warning text {
  display: block;
  margin-bottom: 5px;
}
.course-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.field-label {
  font-size: 12px;
  color: #617699;
  margin-top: 5px;
}
.form-input {
  border: 1px solid #d8e7fb;
  border-radius: 9px;
  box-sizing: border-box;
  width: 100%;
  min-height: 39px;
  padding: 9px 10px;
  font-size: 14px;
  background: #fbfdff;
  line-height: 1.6;
}
.switch-field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 9px 0;
}
.import-course {
  border-bottom: 1px solid #edf3fa;
  padding: 12px 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.result-link {
  margin: 9px 0 0;
  width: 100%;
  padding: 9px 10px;
  text-align: left;
  background: #f2f8ff;
  border: 1px solid #e1edfd;
  border-radius: 9px;
  color: #2469bd;
  font-size: 13px;
  line-height: 1.6;
  white-space: normal;
}
.result-link text {
  display: block;
}
.result-link::after {
  border: 0;
}
.image-preview image {
  width: 100%;
  height: 170px;
}
.progress-note {
  padding: 10px 0 16px 39px;
  color: #6482a9;
  font-size: 13px;
}
.error-panel {
  margin: 0 0 12px 39px;
  border: 1px solid #f4d3c4;
  border-radius: 13px;
  background: #fff7f2;
  color: #a35635;
  padding: 12px;
  font-size: 13px;
  line-height: 1.7;
}
.conversation-end {
  height: 12px;
}
checkbox {
  transform: scale(0.75);
  margin-left: -5px;
}
@media (max-width: 350px) {
  .conversation-content {
    padding: 10px;
  }
  .quick-grid {
    gap: 7px;
  }
  .quick-card {
    padding: 10px 4px 10px 6px;
    gap: 4px;
  }
  .quick-icon {
    width: 27px;
  }
  .quick-title {
    font-size: 12px;
  }
  .quick-description {
    font-size: 10px;
  }
  .welcome-title {
    font-size: 19px;
  }
  .welcome-art {
    width: 150px;
    right: -23px;
    opacity: 0.8;
  }
  .welcome-description {
    max-width: 180px;
    font-size: 11px;
  }
  .task-panel {
    margin-left: 0;
  }

}
</style>
