<script setup lang="ts">
import { listCourseOptions } from '../api/courses';
import { ref } from 'vue';
import { ApiError, post, idempotencyKey } from '../api/client';
import type { Course, SaveResult, Draft } from '../api/types';
import { usePage, useAction, go } from '../composables/usePage';
import { useDraft } from './stores/draft';
import { draftRequestKey } from '../stores/draftLifetime';
import { useAppMode } from '../stores/appMode';
import PageFrame from '../components/PageFrame.vue';
import AssignmentEditor from '../components/AssignmentEditor.vue';
import AssignmentMatchReview from '../components/AssignmentMatchReview.vue';
import { makeChange, verifiedDuplicate } from '../api/assignmentMatch';
import type { AssignmentDecision, AssignmentMatch, MatchField } from '../api/types';
import { compareDraft } from '../composables/compareAssignment';
import RobotBanner from '../components/RobotBanner.vue';
import LoadState from '../components/LoadState.vue';
const ui = uni;
const appMode = useAppMode();
const store = useDraft(),
  courses = ref<Course[]>([]),
  key = draftRequestKey(store.result?.localRequestKey);
if (store.result) store.result.localRequestKey = key;
const { busy, act } = useAction();
const match = ref<AssignmentMatch>();
const reviewed = ref<Draft>();
let pendingChange: { hash: string; key: string } | undefined;
const { loading, error, refresh } = usePage(
  async () => {
    await appMode.refresh();
    courses.value = (await listCourseOptions()).items;
  },
  true,
  { autoRefresh: false },
);
async function save(d: Draft) {
  if (!appMode.allowsAssignmentCreation(d.expectedAction)) return;
  await act(async () => {
    reviewed.value = d;
    const source = store.result?.sourceText || d.sourceText || store.result?.sourceEvidence?.join('\n');
    let result: AssignmentMatch;
    try {
      result = await compareDraft(d, source);
    } catch {
      result = { kind: 'UNCERTAIN', method: 'RULE', differences: [], degraded: true };
    }
    if (result.kind === 'NEW' && !result.degraded) await persist({ type: 'CREATE', allowDuplicate: false });
    else match.value = result;
  });
}
async function persist(decision: AssignmentDecision) {
  const draft = reviewed.value;
  if (!draft) return;
  let result: SaveResult;
  try {
    if (decision.type === 'CHANGE') {
      const body = {
        courseId: draft.courseId, baseAssignmentVersion: decision.baseAssignmentVersion,
        changes: Object.fromEntries(decision.fields.map((field) => [field, draft[field]])),
        expectedAction: decision.expectedAction, evidence: decision.evidence,
      };
      // 相同变更的重试沿用幂等键，目标或内容变化后重新生成。
      const hash = JSON.stringify([decision.targetAssignmentId, body]);
      if (pendingChange?.hash !== hash) pendingChange = { hash, key: idempotencyKey() };
      result = await post<SaveResult>('/ai/assignment-changes/' + decision.targetAssignmentId, body, pendingChange.key);
    } else {
      result = await post<SaveResult>('/assignments', {
        ...draft, extractionId: store.result?.extractionId, aiDuplicateCheck: true,
        allowDuplicate: decision.allowDuplicate,
      }, key);
    }
  } catch (e) {
    if (e instanceof ApiError && e.code === 'DUPLICATE_ASSIGNMENT') {
      match.value = verifiedDuplicate;
      return;
    }
    if (e instanceof ApiError && ['TARGET_VERSION_CONFLICT', 'PERMISSION_CHANGED'].includes(e.code)) match.value = undefined;
    throw e;
  }
  store.result = null;
  uni.$emit('business-refresh');
  if (result.resultType === 'PENDING_REVIEW')
    uni.redirectTo({ url: '/pages/assignment/detail?id=' + result.id });
  else uni.redirectTo({ url: '/pages/assignment/detail?id=' + result.id + '&reminder=saved' });
}
function updateMatched(fields: MatchField[]) {
  if (!match.value) return;
  const isMember = courses.value.find((course) => String(course.id) === String(reviewed.value?.courseId))?.myRole === 'MEMBER';
  const decision = makeChange(match.value, fields, isMember);
  return act(() => persist(decision));
}
function change(d: Draft) {
  if (store.result) store.result.draft = d;
}
</script>
<template>
  <PageFrame
    account-only
    :title="store.result?.sourceType === 'IMAGE' ? '截图识别结果' : '作业草稿核对'"
  >
    <RobotBanner
      v-if="store.result?.sourceType === 'IMAGE'"
      title="已提取作业草稿"
      description="先核对原图和字段，再确认保存。"
    />
    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <view v-if="store.result?.sourceType === 'IMAGE' && store.sourceImagePath" class="card">
      <view class="h2">原始截图</view>
      <image
        :src="store.sourceImagePath"
        mode="aspectFit"
        style="width: 100%; height: 200px"
        @click="ui.previewImage({ urls: [store.sourceImagePath] })"
      />
      <view class="caption">点击放大，对照截图补充和核对。</view>
    </view>
    <view v-if="match" class="card">
      <AssignmentMatchReview
        :match="match"
        :busy="busy"
        :member="courses.find((course) => String(course.id) === String(reviewed?.courseId))?.myRole === 'MEMBER'"
        @create="act(() => persist({ type: 'CREATE', allowDuplicate: true }))"
        @update="updateMatched"
        @view="go('/pages/assignment/detail?id=' + $event)"
        @cancel="match = undefined"
      />
    </view>
    <AssignmentEditor
      v-else-if="store.result"
      :initial="store.result.draft"
      :courses="courses"
      :saving="busy"
      ai
      :needs-review="store.result.needsReview"
      :source-evidence="store.result.sourceEvidence"
      :source-type="store.result.sourceType"
      :course-name-hint="store.result.courseNameHint"
      @save="save"
      @change="change"
    />
    <view v-else class="card empty">
      当前没有待核对草稿
      <button class="btn primary" @click="go('/pages-ai/input')">粘贴通知</button>
    </view>
  </PageFrame>
</template>
