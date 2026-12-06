<script setup lang="ts">
import { computed, ref } from 'vue';
import { ApiError, get, post, idempotencyKey } from '../api/client';
import type { AiResult, Course, Draft, SaveResult } from '../api/types';
import { methodLabels } from '../api/types';
import { useDraft } from './stores/draft';
import { draftRequestKey } from '../stores/draftLifetime';
import { useAppMode } from '../stores/appMode';
import { go, stamp, requireLogin } from '../composables/usePage';
import PageFrame from '../components/PageFrame.vue';
import EstimateInput from '../components/EstimateInput.vue';
import { assignmentEstimateFields, estimateMinutesHint, validEstimateInput } from '../utils/assignmentEstimate';
import { useVoiceInput } from './composables/useVoiceInput';
import { formatMessageTimes } from '../utils/time';
const maxMessageLength = 200;
const estimateText = ref('');
const pendingVoiceInput = ref(false);
const turns = ref<{ role: string; text: string }[]>([]),
  message = ref(''),
  conversationId = ref(''),
  result = ref<AiResult>(),
  busy = ref(false),
  creating = ref(false),
  createPending = ref(false),
  createError = ref(''),
  createdReceipt = ref<{ result: SaveResult; courseId: string }>(),
  overflowTranscript = ref(''),
  error = ref(''),
  errorKind = ref<'speech' | 'reply' | 'recording' | 'input' | null>(null),
  failedInput = ref('');
const store = useDraft();
const appMode = useAppMode();
let createRequest: { key: string; payload: Draft } | undefined;
const draftLocked = computed(() => creating.value || createPending.value || !!createdReceipt.value);
const createLabel = computed(() => {
  if (creating.value) return '创建中…';
  if (createdReceipt.value)
    return createdReceipt.value.result.resultType === 'PENDING_REVIEW' ? '查看审核' : '查看作业';
  return createPending.value ? '重试创建' : '确认创建';
});
const draftCourseLabel = computed(() => {
  if (!result.value?.draft.courseId || !result.value.courseName) return '待确认';
  return (
    result.value.courseName +
    (result.value.courseTeacherName ? ' · ' + result.value.courseTeacherName : '')
  );
});
const voice = useVoiceInput({
  canStart: () => !busy.value && !draftLocked.value,
  onError(text, stage) {
    error.value = text;
    errorKind.value = stage === 'transcription' ? 'speech' : 'recording';
  },
  async onText(text) {
    if (draftLocked.value) return;
    const combined = [message.value.trim(), text].filter(Boolean).join('\n');
    if (combined.length > maxMessageLength) {
      overflowTranscript.value = text;
      error.value = '每次最多200字，请精简输入内容后再补充本次语音文字';
      errorKind.value = 'input';
      return;
    }
    overflowTranscript.value = '';
    pendingVoiceInput.value = true;
    message.value = combined;
    await requestReply(true);
  },
});
const { phase, elapsed, active: voiceActive, canRetry } = voice;
const primaryAction = computed(() => {
  if (draftLocked.value)
    return {
      label: creating.value ? '正在创建作业…' : '请先查看创建结果',
      action: 'wait',
      loading: false,
    };
  if (busy.value) return { label: '正在整理…', action: 'wait', loading: true };
  if (phase.value === 'recording') return { label: '结束并识别', action: 'stop', loading: false };
  if (phase.value === 'starting') return { label: '准备录音中…', action: 'wait', loading: true };
  if (phase.value === 'stopping') return { label: '正在结束录音…', action: 'wait', loading: true };
  if (phase.value === 'transcribing')
    return { label: '正在转文字…', action: 'wait', loading: true };
  if (errorKind.value === 'speech' && canRetry.value && !message.value.trim())
    return { label: '重试语音识别', action: 'retrySpeech', loading: false };
  if (errorKind.value === 'reply' && message.value.trim() === failedInput.value)
    return { label: '重新发送', action: 'send', loading: false };
  return { label: '识别并生成作业', action: 'send', loading: false };
});
const errorTitle = computed(() => {
  if (errorKind.value === 'speech' && canRetry.value) return '语音识别失败，录音已保留';
  if (errorKind.value === 'reply') return '整理失败，文字已保留';
  return error.value;
});
function clearError() {
  error.value = '';
  errorKind.value = null;
}
function startVoice() {
  if (busy.value || voiceActive.value || draftLocked.value || !requireLogin()) return;
  clearError();
  return voice.start();
}
function useExample() {
  if (busy.value || voiceActive.value || draftLocked.value) return;
  message.value = '高等数学第三章习题1—5，明晚前交学习通。';
}
async function handlePrimary() {
  if (primaryAction.value.action === 'stop') return voice.finish();
  if (primaryAction.value.action === 'wait') return;
  if (primaryAction.value.action === 'retrySpeech') {
    clearError();
    return voice.retry();
  }
  if (voiceActive.value) return;
  await requestReply();
}
async function requestReply(voiceInput = false) {
  if (busy.value || draftLocked.value) return;
  if (!message.value.trim()) {
    uni.showToast({ title: '请先输入作业信息', icon: 'none' });
    return;
  }
  const input = message.value.trim();
  if (input.length > maxMessageLength) {
    uni.showToast({ title: '作业信息不能超过200字', icon: 'none' });
    return;
  }
  if (!requireLogin()) return;
  voice.discardRecording();
  busy.value = true;
  clearError();
  try {
    const r = await post<AiResult>('/ai/chat', {
      mode: 'CHAT_CREATE',
      message: input,
      conversationId: conversationId.value || undefined,
      consent: true,
      voiceInput: voiceInput || pendingVoiceInput.value,
    });
    turns.value.push(
      { role: 'me', text: input },
      { role: 'assistant', text: r.reply || r.followUpQuestion || '请核对草稿。' },
    );
    message.value = '';
    pendingVoiceInput.value = false;
    conversationId.value = r.conversationId || '';
    result.value = { ...r, sourceType: 'CHAT_CREATE' };
    createError.value = '';
    createRequest = undefined;
    overflowTranscript.value = '';
  } catch (e) {
    error.value = e instanceof Error ? e.message : '本次回复未完成，可重试';
    errorKind.value = 'reply';
    failedInput.value = input;
    if (e instanceof ApiError && e.code === 'CONVERSATION_EXPIRED') conversationId.value = '';
  } finally {
    busy.value = false;
  }
}
function review() {
  if (result.value && !voiceActive.value && !busy.value && !draftLocked.value) {
    if (!validEstimateInput(estimateText.value)) {
      createError.value = estimateMinutesHint;
      return;
    }
    Object.assign(result.value.draft, assignmentEstimateFields(estimateText.value));
    store.result = result.value;
    go('/pages-ai/review');
  }
}
function manualAdd() {
  if (!draftLocked.value) go('/pages-assignment/editor');
}
function openCreated() {
  const receipt = createdReceipt.value;
  if (!receipt) return;
  uni.redirectTo({
    url:
      receipt.result.resultType === 'PENDING_REVIEW'
        ? '/pages/assignment/detail?id=' + receipt.result.id
        : '/pages/assignment/detail?id=' + receipt.result.id + '&reminder=saved',
    fail: () => {
      createError.value = '创建操作已完成，请点击按钮查看结果';
    },
  });
}
async function confirmCreate() {
  if (creating.value || busy.value || voiceActive.value) return;
  if (createdReceipt.value) {
    openCreated();
    return;
  }
  const current = result.value;
  if (!current) return;
  if (!createRequest) {
    if (!validEstimateInput(estimateText.value)) {
      createError.value = estimateMinutesHint;
      return;
    }
    if (message.value.trim() || overflowTranscript.value) {
      uni.showToast({ title: '请先发送或清空补充内容', icon: 'none' });
      return;
    }
    const draft = current.draft;
    const due = draft.dueAt ? Date.parse(draft.dueAt) : NaN;
    if (
      !draft.courseId ||
      !draft.title?.trim() ||
      !Number.isFinite(due) ||
      !draft.submissionMethod ||
      !methodLabels[draft.submissionMethod] ||
      current.needsReview?.length ||
      current.followUpQuestion?.trim()
    ) {
      uni.showToast({ title: '请先核对并补全草稿', icon: 'none' });
      review();
      return;
    }
  }
  if (!requireLogin()) return;
  creating.value = true;
  createError.value = '';
  try {
    await appMode.refresh();
    if (!createRequest) {
      const draft = current.draft;
      const course = await get<Course>('/courses/' + draft.courseId);
      if (
        course.status !== 'ACTIVE' ||
        !course.permissions.canCreate ||
        course.assignmentAction === 'READ_ONLY'
      )
        throw new ApiError('COURSE_UNAVAILABLE', '当前课程无法创建作业，请核对课程状态与权限');
      const payload: Draft = {
        ...assignmentEstimateFields(estimateText.value),
        courseId: draft.courseId,
        title: draft.title.trim(),
        description: draft.description ?? null,
        dueAt: draft.dueAt,
        submissionMethod: draft.submissionMethod,
        sourceText: draft.sourceText,
        sourceType: draft.sourceType,
        expectedAction: course.assignmentAction,
        ...(current.extractionId ? { extractionId: current.extractionId } : {}),
      };
      current.localRequestKey = draftRequestKey(current.localRequestKey);
      createRequest = { key: current.localRequestKey, payload };
    }
    // 响应丢失时重用原草稿快照和幂等键，避免重复创建。
    const request = createRequest;
    if (!appMode.allowsAssignmentCreation(request.payload.expectedAction))
      throw new ApiError('FULL_MODE_REQUIRED', '请在完整版发布或提交审核，或选择个人课程。');
    const saved = await post<SaveResult>('/assignments', request.payload, request.key);
    createdReceipt.value = { result: saved, courseId: request.payload.courseId! };
    createRequest = undefined;
    createPending.value = false;
    store.result = null;
    uni.showToast({
      title: saved.resultType === 'PENDING_REVIEW' ? '已提交审核' : '作业已创建',
      icon: 'success',
    });
    openCreated();
  } catch (e) {
    const uncertain =
      createRequest &&
      (!(e instanceof ApiError) || ['NETWORK_ERROR', 'INTERNAL_ERROR'].includes(e.code));
    createPending.value = !!uncertain;
    if (!uncertain) {
      createRequest = undefined;
    }
    createError.value = uncertain
      ? '创建结果暂未确认，请点击“重试创建”获取结果'
      : e instanceof Error
        ? e.message
        : '创建未完成，请重试';
  } finally {
    creating.value = false;
  }
}
</script>
<template>
  <PageFrame title="对话记作业">
    <!-- 对话引导与消息 -->
    <view v-if="!turns.length" class="chat-intro">
      <view class="chat-heading">告诉我作业内容</view>
      <view class="chat-example" @click="useExample">例如：高数第三章习题，明晚交学习通</view>
    </view>
    <view v-for="(t, i) in turns" :key="i" class="bubble" :class="t.role">
      <view v-if="t.role === 'assistant'" class="bot-label">
        <wd-icon name="chat" size="16px" />
        云小铃
      </view>
      {{ t.role === 'assistant' ? formatMessageTimes(t.text) : t.text }}
    </view>
    <!-- 作业草稿及创建结果 -->
    <view v-if="result" class="card draft-card">
      <view class="h2">作业草稿</view>
      <view class="row">
        <text class="row-label">课程</text>
        <text class="row-value draft-course">{{ draftCourseLabel }}</text>
      </view>
      <view class="row">
        <text class="row-label">作业</text>
        <text class="row-value">{{ result.draft.title || '待补充' }}</text>
      </view>
      <view class="row">
        <text class="row-label">截止</text>
        <text class="row-value">{{ stamp(result.draft.dueAt) }}</text>
      </view>
      <view class="row">
        <text class="row-label">方式</text>
        <text class="row-value">
          {{
            result.draft.submissionMethod ? methodLabels[result.draft.submissionMethod] : '待补充'
          }}
        </text>
      </view>
      <view class="muted">{{ result.draft.description }}</view>
      <EstimateInput v-model="estimateText" :disabled="busy || voiceActive || draftLocked" />
      <view
        v-if="result.draft.dueAt && Date.parse(result.draft.dueAt) <= Date.now()"
        class="hint orange-text"
      >
        截止时间已过，仍可创建；保存或批准后仅作为历史记录，不进入待办或截止提醒。
      </view>
      <view class="draft-actions">
        <button class="draft-review" :disabled="busy || voiceActive || draftLocked" @click="review">
          核对草稿
        </button>
        <button
          class="draft-create"
          :loading="creating"
          :disabled="busy || voiceActive || creating"
          @click="confirmCreate"
        >
          {{ createLabel }}
        </button>
      </view>
      <view v-if="createError" class="draft-create-error" role="alert">{{ createError }}</view>
    </view>
    <view v-if="overflowTranscript" class="card read-copy">
      <view class="h2">本次语音文字</view>
      <text selectable>{{ overflowTranscript }}</text>
    </view>
    <!-- 文字与语音输入 -->
    <view class="composer">
      <view v-if="error" class="composer-error" role="alert">
        <wd-icon name="warning" size="18px" />
        <view class="composer-error-copy">
          <text class="composer-error-title">{{ errorTitle }}</text>
          <view v-if="error !== errorTitle" class="composer-error-detail">{{ error }}</view>
        </view>
      </view>
      <textarea
        v-model="message"
        placeholder="输入文字或录音说出作业信息…"
        :maxlength="maxMessageLength"
        :disabled="voiceActive || busy || draftLocked"
        :auto-height="false"
        style="height: 140px"
      />
      <view class="composer-footer">
        <view v-if="phase === 'recording' || phase === 'stopping'" class="voice-status">
          <view class="voice-record-dot" />
          <text>录音中 {{ elapsed }} / 60秒</text>
        </view>
        <button v-else class="voice-trigger" :disabled="draftLocked" @click="startVoice">
          <wd-loading
            v-if="phase === 'starting' || phase === 'transcribing'"
            color="#7250cc"
            size="20px"
          />
          <view v-else class="voice-microphone" aria-hidden="true">
            <view class="voice-mic-head" />
            <view class="voice-mic-arc" />
            <view class="voice-mic-base" />
          </view>
          <text>
            {{
              phase === 'transcribing'
                ? '转文字中'
                : errorKind === 'speech' && canRetry
                  ? '重新录音'
                  : '语音输入'
            }}
          </text>
        </button>
        <text
          v-if="phase === 'recording' || phase === 'stopping'"
          class="voice-cancel"
          @click="voice.cancel"
        >
          取消录音
        </text>
        <text v-else class="composer-count">{{ message.length }}/{{ maxMessageLength }}</text>
      </view>
    </view>
    <button
      class="btn primary chat-primary"
      :class="{ 'chat-primary-recording': phase === 'recording' }"
      :loading="primaryAction.loading"
      :disabled="draftLocked"
      @click="handlePrimary"
    >
      {{ primaryAction.label }}
    </button>
    <button class="manual-link" :disabled="draftLocked" @click="manualAdd">改为手动新增</button>
  </PageFrame>
</template>
<style scoped>
.chat-intro {
  padding: 15px 0 4px;
}
.chat-heading {
  font-size: 20px;
  font-weight: 700;
  line-height: 1.5;
}
.chat-example {
  margin-top: 8px;
  color: #7186a6;
  font-size: var(--yxl-font-meta);
  line-height: 1.7;
}
.composer {
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
  min-height: 0;
  box-sizing: border-box;
}
/* uni-app 原生 textarea 不能随 flex 或自动高度拉伸。 */
.composer textarea {
  flex: none;
  height: 140px;
  min-height: 140px;
  max-height: 140px;
  line-height: 1.7;
}
.composer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: auto;
}
.composer-error {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 11px;
  background: #fff5e3;
  color: #b97314;
  font-size: var(--yxl-font-meta);
  line-height: 1.6;
}
.composer-error-copy {
  min-width: 0;
  overflow-wrap: anywhere;
}
.composer-error-title {
  font-weight: 600;
}
.composer-error-detail {
  margin-top: 3px;
  color: #947548;
}
.voice-trigger {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 44px;
  margin: 0;
  padding: 0 14px;
  border: 1px solid #d8c9fa;
  border-radius: 22px;
  background: #f0eaff;
  color: #7250cc;
  font-size: var(--yxl-font-meta);
  font-weight: 600;
  line-height: 1.5;
  box-shadow: 0 3px 8px #7250cc15;
}
.voice-trigger::after {
  border: 0;
}
.voice-microphone {
  position: relative;
  width: 24px;
  height: 26px;
  flex-shrink: 0;
}
.voice-mic-head {
  position: absolute;
  top: 2px;
  left: 8px;
  width: 8px;
  height: 13px;
  border-radius: 5px;
  background: currentColor;
}
.voice-mic-arc {
  position: absolute;
  top: 8px;
  left: 4px;
  width: 16px;
  height: 12px;
  border: 2px solid currentColor;
  border-top: 0;
  border-radius: 0 0 10px 10px;
  box-sizing: border-box;
}
.voice-mic-base {
  position: absolute;
  top: 20px;
  left: 11px;
  width: 2px;
  height: 4px;
  background: currentColor;
}
.voice-mic-base::after {
  position: absolute;
  bottom: 0;
  left: -4px;
  width: 10px;
  height: 2px;
  border-radius: 1px;
  background: currentColor;
  content: '';
}
.composer-count {
  color: #8a97a9;
  font-size: var(--yxl-font-meta);
  white-space: nowrap;
}
.voice-status {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 44px;
  font-size: var(--yxl-font-meta);
  color: #e4515c;
}
.voice-record-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: currentColor;
}
.voice-cancel {
  padding: 12px 0 12px 10px;
  color: #e4515c;
  font-size: var(--yxl-font-meta);
}
.chat-primary-recording {
  background: #e4515c;
  box-shadow: 0 5px 12px #e4515c20;
}
.manual-link {
  margin: 8px 0 0;
  padding: 12px;
  border: 0;
  background: transparent;
  color: #247aff;
  font-size: var(--yxl-font-body);
  font-weight: 600;
  line-height: 1.5;
}
.manual-link::after {
  border: 0;
}
.draft-actions {
  display: flex;
  gap: 12px;
  margin-top: 20px;
}
.draft-actions button {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 48px;
  margin: 0;
  padding: 11px 8px;
  border: 1px solid #bad1fa;
  border-radius: 12px;
  font-size: var(--yxl-font-body);
  font-weight: 600;
  line-height: 1.5;
}
.draft-actions button::after {
  border: 0;
}
.draft-actions .draft-review {
  background: #f2f7ff;
  color: #1765d8;
}
.draft-actions .draft-create {
  border-color: #1769e8;
  background: #1769e8;
  color: #fff;
  box-shadow: 0 4px 10px #247aff20;
}
.draft-actions button:active:not([disabled]) {
  opacity: 0.85;
}
.draft-actions button[disabled] {
  opacity: 0.55;
}
.draft-create-error {
  margin-top: 12px;
  color: #ba501b;
  font-size: var(--yxl-font-meta);
  line-height: 1.6;
}
</style>
