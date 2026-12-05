<script setup lang="ts">
/** @description 编辑和核对作业草稿，并按课程权限选择提交方式。 */
import { reactive, computed, ref, watch } from 'vue';
import type { Draft, Course } from '../api/types';
import { methodLabels } from '../api/types';
import { useAppMode } from '../stores/appMode';
import DeadlineInput from './DeadlineInput.vue';
import EstimateInput from './EstimateInput.vue';
import { assignmentEstimateFields, estimateMinutesHint, validEstimateInput } from '../utils/assignmentEstimate';
import UiNote from './UiNote.vue';
const props = defineProps<{
  initial?: Partial<Draft>;
  courses: Course[];
  saving: boolean;
  demo?: boolean;
  editing?: boolean;
  /** 编辑时用于判断截止时间是否被修改。 */
  originalDueAt?: string | null;
  ai?: boolean;
  /** 识别结果中需要用户核对的字段名。 */
  needsReview?: string[];
  sourceEvidence?: string[];
  sourceType?: string;
  courseNameHint?: string | null;
  hideEstimate?: boolean;
}>();
const emit = defineEmits<{ save: [draft: Draft]; change: [draft: Draft] }>();
const appMode = useAppMode();
const form = reactive<Draft>({
  courseId: null,
  description: '',
  dueAt: null,
  submissionMethod: null,
  ...props.initial,
  title: props.initial?.title || '',
});
const estimateText = ref(String(props.initial?.estimatedMinutes ?? ''));
watch(estimateText, (value) => {
  if (!props.hideEstimate && validEstimateInput(value)) Object.assign(form, assignmentEstimateFields(value));
});
const selectable = computed(() =>
  props.courses.filter(
    (course) => props.editing || appMode.allowsAssignmentCreation(course.assignmentAction),
  ),
);
const selected = computed(() => selectable.value.find((c) => c.id === form.courseId));
let submissionMethodOverridden =
  !!props.initial?.submissionMethod ||
  !!(props.ai && props.needsReview?.includes('submissionMethod'));
// 已有提交方式或 AI 标记待核对时不套用课程默认值，避免覆盖需要核对的信息。
watch(
  selected,
  (course) => {
    if (props.editing || submissionMethodOverridden) return;
    form.submissionMethod = course?.defaultSubmissionMethod || 'OTHER';
  },
  { immediate: true },
);
const action = computed(() => selected.value?.assignmentAction);
const label = computed(() =>
  props.editing
    ? '保存修改'
    : action.value === 'PROPOSE'
      ? '提交审核'
      : action.value === 'PUBLISH'
        ? '发布作业'
        : props.ai
          ? '确认并保存作业'
          : '保存作业',
);
const options = computed(() =>
  selectable.value
    .filter((c) => c.status === 'ACTIVE')
    .map((c) => ({
      ...c,
      displayLabel: props.demo
        ? c.name + ' · 示例课程'
        : c.name + ' · ' + (c.teacherName || '老师未填') + ' · #' + c.id,
    })),
);
const methods = Object.keys(methodLabels) as (keyof typeof methodLabels)[];
const error = reactive<Record<string, string>>({});
const reviewLabels: Record<string, string> = {
  courseId: '所属课程',
  title: '作业名称',
  description: '作业说明',
  dueAt: '截止时间',
  submissionMethod: '提交方式',
  sourceText: '来源文字',
  sourceEvidence: '识别片段',
};
const reviewText = computed(() =>
  props.needsReview?.map((field) => reviewLabels[field] || field).join('、'),
);
const evidenceNeedsReview = computed(
  () => !form.sourceText || props.needsReview?.includes('sourceEvidence'),
);
function needsFieldReview(field: string) {
  return props.ai && !!props.needsReview?.includes(field);
}
const deadlinePassed = computed(() => {
  const due = form.dueAt ? Date.parse(form.dueAt) : NaN;
  return Number.isFinite(due) && due <= Date.now();
});
const changesSavedDeadline = computed(
  () => !!props.originalDueAt && Date.parse(form.dueAt || '') !== Date.parse(props.originalDueAt),
);
watch(form, () => emit('change', { ...form }), { deep: true });
function chooseCourse(e: { detail: { value: string | number } }) {
  form.courseId = options.value[Number(e.detail.value)]?.id || null;
}
function createCourse() {
  uni.navigateTo({ url: '/pages-course/editor' });
}
function chooseSubmissionMethod(e: { detail: { value: string | number } }) {
  submissionMethodOverridden = true;
  form.submissionMethod = methods[Number(e.detail.value)];
}
/** 校验课程权限及截止时间，提交经用户核对的草稿。 */
function submit() {
  if (props.demo) {
    emit('save', { ...form });
    return;
  }
  if (!props.hideEstimate && !validEstimateInput(estimateText.value)) {
    uni.showToast({ title: estimateMinutesHint, icon: 'none' });
    return;
  }
  Object.keys(error).forEach((k) => delete error[k]);
  if (!selected.value)
    error.courseId = appMode.fullMode ? '请选择有权限的有效课程' : '请选择可保存作业的个人课程';
  if (!form.title.trim()) error.title = '请填写作业名称';
  const due = form.dueAt ? Date.parse(form.dueAt) : NaN;
  if (!Number.isFinite(due)) error.dueAt = '请选择有效的明确截止时间';
  // 允许保留已过期的原截止时间，但修改时必须选择未来时间。
  else if (changesSavedDeadline.value && due <= Date.now())
    error.dueAt = '修改截止时间时请选择未来的明确时间';
  if (!form.submissionMethod) error.submissionMethod = '请选择一种提交方式';
  if (Object.keys(error).length) {
    uni.showToast({ title: '请补充并核对必填项', icon: 'none' });
    return;
  }
  if (due <= Date.now()) uni.showToast({ title: '截止时间已过，将保留为历史记录', icon: 'none' });
  emit('save', {
    ...form,
    ...(!props.hideEstimate ? assignmentEstimateFields(estimateText.value) : {}),
    title: form.title.trim(),
    expectedAction: action.value,
  });
}
</script>
<template>
  <UiNote v-if="!demo && (ai || selected)" :icon="ai ? 'chat' : 'secured'">
    {{
      ai
        ? '已保留识别到的内容，请补充缺项并核对。确认后才会保存。'
        : action === 'PROPOSE'
          ? '你是课程普通成员，新增作业需经管理员审核后发布。'
          : action === 'PUBLISH'
            ? '你是课程管理员，发布后课程成员可见。每人的完成状态独立记录。'
            : '该课程仅供你使用，保存的作业仅自己可见。'
    }}
  </UiNote>
  <!-- 作业基本信息 -->
  <view class="card form-card">
    <view class="field">
      <view class="field-label">
        所属课程
        <text class="required">*</text>
      </view>
      <view v-if="editing" class="input">{{ selected?.name || '所属课程' }}</view>
      <picker
        v-else-if="options.length"
        :range="options"
        range-key="displayLabel"
        @change="chooseCourse"
      >
        <view class="input">
          <text>
            {{
              selected
                ? selected.name +
                  (demo ? ' · 示例课程' : selected.everShareable ? ' · 共享课程' : ' · 仅自己使用')
                : '请选择课程'
            }}
          </text>
          <wd-icon name="arrow-right" color="#a4b5cb" size="14px" />
        </view>
      </picker>
      <view v-else class="input">
        {{ appMode.fullMode ? '还没有可选课程' : '还没有可选的个人课程' }}
      </view>
      <view v-if="ai && courseNameHint" class="hint">识别到的课程：{{ courseNameHint }}</view>
      <view
        v-if="needsFieldReview('courseId') && !selected && !error.courseId"
        class="hint orange-text"
      >
        尚未确定所属课程，请手动选择；列表中没有时可先创建课程。
      </view>
      <view v-if="error.courseId" class="hint red-text">{{ error.courseId }}</view>
      <button
        v-if="!editing && ((ai && !selected) || (!demo && !options.length))"
        class="btn secondary"
        @click="createCourse"
      >
        创建课程
      </button>
    </view>
    <view class="field">
      <view class="field-label">
        作业名称
        <text class="required">*</text>
      </view>
      <view class="input">
        <input v-model="form.title" placeholder="这次需要完成什么？" :maxlength="180" />
      </view>
      <view v-if="error.title" class="hint red-text">{{ error.title }}</view>
      <view v-else-if="needsFieldReview('title') && !form.title" class="hint orange-text">
        未识别到作业名称，请手动填写。
      </view>
    </view>
    <view class="field">
      <view class="field-label">
        作业说明
        <text class="optional">选填</text>
      </view>
      <view class="input textarea">
        <textarea
          v-model="form.description"
          placeholder="填写作业内容、提交地址、格式和其他要求"
          :maxlength="10000"
          auto-height
        />
      </view>
    </view>
    <view class="field">
      <view class="field-label">
        截止时间
        <text class="required">*</text>
      </view>
      <DeadlineInput
        v-model="form.dueAt"
        :warn="needsFieldReview('dueAt')"
        :default-end-of-day="!editing && !ai"
      />
      <view v-if="deadlinePassed && !changesSavedDeadline" class="hint orange-text">
        截止时间已过，仍可继续保存或提交；保存或批准后仅作为历史记录，不进入待办或截止提醒。
      </view>
      <view
        v-if="error.dueAt || needsFieldReview('dueAt')"
        class="hint"
        :class="error.dueAt ? 'red-text' : 'orange-text'"
      >
        {{
          error.dueAt ||
          (form.dueAt
            ? '识别出的截止时间仍需核对，请确认完整日期和时刻。'
            : '截止时间尚未确定，请补充完整日期和时刻。')
        }}
      </view>
    </view>
    <EstimateInput v-if="!hideEstimate" v-model="estimateText" :disabled="saving" />
    <view class="field">
      <view class="field-label">
        提交方式
        <text class="required">*</text>
      </view>
      <picker
        :range="methods.map((m) => methodLabels[m])"
        :value="form.submissionMethod ? methods.indexOf(form.submissionMethod) : 0"
        @change="chooseSubmissionMethod"
      >
        <view class="input">
          <text>
            {{ form.submissionMethod ? methodLabels[form.submissionMethod] : '请选择一种提交方式' }}
          </text>
          <wd-icon name="arrow-right" color="#a4b5cb" size="14px" />
        </view>
      </picker>
      <view v-if="error.submissionMethod" class="hint red-text">{{ error.submissionMethod }}</view>
      <view
        v-else-if="needsFieldReview('submissionMethod') && !form.submissionMethod"
        class="hint orange-text"
      >
        提交方式尚未确定，请手动选择。
      </view>
    </view>
  </view>
  <!-- AI 识别依据与待核对项 -->
  <view v-if="ai" class="card">
    <view class="section">
      <text class="h2">{{ evidenceNeedsReview ? '识别片段（待核对）' : '原文依据' }}</text>
      <text class="caption">{{ sourceType === 'IMAGE' ? '来自所选截图' : '来自输入通知' }}</text>
    </view>
    <view v-for="(e, i) in sourceEvidence" :key="i" class="evidence">“{{ e }}”</view>
    <view v-if="!sourceEvidence?.length" class="muted">
      未提供可核对的原文片段，请手动逐字段检查。
    </view>
    <view v-else-if="evidenceNeedsReview" class="hint orange-text">
      部分片段尚未与完整来源文字核对，请对照{{ sourceType === 'IMAGE' ? '截图' : '原通知' }}确认。
    </view>
    <view v-if="needsReview?.length" class="hint orange-text">待核对：{{ reviewText }}</view>
    <view class="field" style="margin-top: 16px">
      <view class="field-label">
        来源文字
        <text class="optional">选填</text>
      </view>
      <view class="caption">
        {{
          form.sourceText
            ? '将随作业保存；共享发布后成员可查看，请核对并移除无关聊天。'
            : '未提取到完整原文，可对照原通知补充。留空时将保存你确认后的作业信息。'
        }}
      </view>
      <view class="input textarea" style="margin-top: 8px">
        <textarea
          v-model="form.sourceText"
          placeholder="可补充与本作业有关的通知原文"
          :maxlength="20000"
          :auto-height="false"
          style="height: 160px"
        />
      </view>
    </view>
  </view>
  <UiNote v-if="editing && selected?.everShareable" tone="orange">
    修改将影响课程成员，个人完成状态保持原样。
  </UiNote>
  <button class="btn primary" :loading="saving" :disabled="saving" @click="submit">
    {{ label }}
  </button>
  <view class="action-caption">
    {{
      action === 'PROPOSE'
        ? '审核结果将在消息中心通知你。'
        : ai && appMode.fullMode
          ? '确认后按当前课程权限保存、发布或提交审核。'
          : '保存前请再次核对截止时间和提交方式。'
    }}
  </view>
</template>
