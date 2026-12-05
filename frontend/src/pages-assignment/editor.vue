<script setup lang="ts">
import { listCourseOptions } from '../api/courses';
import { ref, computed } from 'vue';
import { useDraft } from './stores/draft';
import { useSession } from '../stores/session';
import { useAppMode } from '../stores/appMode';
import { onLoad } from '@dcloudio/uni-app';
import { get, post, put, idempotencyKey } from '../api/client';
import type { Task, Course, Draft, Page, SaveResult, Proposal } from '../api/types';
import { usePage, useAction, confirm, requireLogin, returnToAssignment } from '../composables/usePage';
import { exampleCourses } from '../utils/exampleAssignments';
import PageFrame from '../components/PageFrame.vue';
import AssignmentEditor from '../components/AssignmentEditor.vue';
import LoadState from '../components/LoadState.vue';
const id = ref(''),
  proposalId = ref(''),
  courseId = ref(''),
  initial = ref<Partial<Draft>>(),
  originalDueAt = ref<string | null>(),
  sharedAssignment = ref(false),
  courses = ref<Course[]>([]),
  key = ref(idempotencyKey());
const { busy, act } = useAction();
const drafts = useDraft(),
  session = useSession();
const appMode = useAppMode();
const draftKey = computed(() =>
  proposalId.value
    ? 'proposal:' + proposalId.value
    : id.value
      ? 'edit:' + id.value
      : 'new:' + courseId.value,
);
function keep(d: Draft) {
  if (session.authenticated) drafts.saveManual(draftKey.value, d, session.user?.id || '');
}
onLoad((q) => {
  id.value = q?.id || '';
  proposalId.value = q?.proposalId || '';
  courseId.value = q?.courseId || '';
});
const { loading, error, refresh } = usePage(
  async () => {
    if (!session.authenticated) {
      if (!id.value && !proposalId.value) {
        courses.value = exampleCourses();
        initial.value = {};
      }
      return;
    }
    await appMode.refresh();
    if (proposalId.value && !appMode.fullMode) return;
    courses.value = (await listCourseOptions()).items;
    if (initial.value) return;
    key.value = drafts.requestKey(draftKey.value);
    const assignment = id.value ? await get<Task>('/assignments/' + id.value) : undefined;
    originalDueAt.value = assignment?.dueAt;
    sharedAssignment.value = assignment?.visibility === 'COURSE';
    const saved = drafts.getManual(draftKey.value, session.user?.id || '');
    if (saved) {
      initial.value = saved;
      return;
    }
    if (assignment) {
      const a = assignment;
      initial.value = {
        courseId: a.courseId,
        title: a.title,
        description: a.description,
        dueAt: a.dueAt,
        submissionMethod: a.submissionMethod,
        estimatedMinutes: a.estimatedMinutes,
        sourceText: a.sourceText,
        sourceType: a.sourceType,
        expectedVersion: a.version,
      };
    } else if (proposalId.value) {
      const rows = await get<Page<Proposal>>(
        '/courses/' + courseId.value + '/proposals?pageSize=100',
      );
      const p = rows.items.find((p) => p.id === proposalId.value);
      if (!p) throw Error('投稿不存在');
      initial.value = { ...p.draft, expectedVersion: p.version };
    } else initial.value = { courseId: courseId.value || null };
  },
  false,
  { autoRefresh: false, refreshOnShow: false },
);
async function save(draft: Draft) {
  if (!requireLogin()) return;
  if (
    (!appMode.fullMode && (proposalId.value || sharedAssignment.value)) ||
    (!id.value && !appMode.allowsAssignmentCreation(draft.expectedAction))
  )
    return;
  if (id.value && sharedAssignment.value && !(await confirm('修改将影响课程成员，确认保存？')))
    return;
  await act(async () => {
    const r = proposalId.value
      ? await put<SaveResult>('/proposals/' + proposalId.value, draft)
      : id.value
        ? await put<SaveResult>('/assignments/' + id.value, draft)
        : await post<SaveResult>('/assignments', draft, key.value);
    drafts.removeManual(draftKey.value);
    uni.showToast({
      title: r.resultType === 'PENDING_REVIEW' || proposalId.value ? '已提交审核' : '保存成功',
      icon: 'success',
    });
    if (r.resultType === 'PENDING_REVIEW' || proposalId.value)
      uni.redirectTo({ url: '/pages/assignment/detail?id=' + r.id });
    else returnToAssignment(r.id, id.value ? undefined : 'saved');
  });
}
</script>
<template>
  <PageFrame
    :title="id ? '编辑作业' : proposalId ? '修订投稿' : '新增作业'"
    :account-only="!!id || !!proposalId"
    :full-only="!!proposalId || sharedAssignment"
    :demo-description="id || proposalId ? undefined : '可以试填，保存需登录'"
  >
    <LoadState :loading="loading && !initial" :error="error" @retry="refresh" />
    <AssignmentEditor
      v-if="initial"
      :initial="initial"
      :courses="courses"
      :saving="busy"
      :demo="!session.authenticated"
      :editing="!!id || !!proposalId"
      :original-due-at="originalDueAt"
      @save="save"
      @change="keep"
    />
  </PageFrame>
</template>
