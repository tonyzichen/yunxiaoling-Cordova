<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { get, post, del, token } from '../../api/client';
import type { Course, Task, Page } from '../../api/types';
import { methodLabels } from '../../api/types';
import { usePage, useAction, go, confirm } from '../../composables/usePage';
import PageFrame from '../../components/PageFrame.vue';
import CourseHero from '../../components/CourseHero.vue';
import TaskCard from '../../components/TaskCard.vue';
import UiNote from '../../components/UiNote.vue';
import LoadState from '../../components/LoadState.vue';
import { exampleAssignments, exampleCourses } from '../../utils/exampleAssignments';

const id = ref('');
const course = ref<Course>();
const tasks = ref<Task[]>([]);
const more = ref(false);
const page = ref(1);

onLoad((q) => {
  id.value = q?.id || '';
});

const example = computed(() => exampleCourses().find((item) => item.id === id.value));
const { busy, act } = useAction();

const { loading, error, refresh } = usePage(
  async () => {
    page.value = 1;
    if (example.value) {
      course.value = example.value;
      tasks.value = exampleAssignments().filter((task) => task.courseId === id.value);
      return;
    }
    if (!token()) return;
    course.value = await get<Course>('/courses/' + id.value);
    if (page.value !== 1) return;
    const r = await get<Page<Task>>('/assignments?courseId=' + id.value + '&pageSize=30');
    if (page.value === 1) {
      tasks.value = r.items;
      more.value = tasks.value.length < Number(r.total);
    }
  },
  false,
  { autoRefresh: () => page.value === 1 && !busy.value },
);

async function lifecycle(restore = false) {
  if (
    !course.value ||
    !(await confirm(
      restore
        ? '恢复后将重新开启本课程作业待办和原生提醒。'
        : '归档后课程下作业将进入只读历史并停止提醒，可随时恢复。',
      restore ? '恢复课程' : '归档课程',
    ))
  )
    return;
  await act(async () => {
    await post('/courses/' + id.value + (restore ? '/restore' : '/archive'), {
      expectedVersion: course.value!.version,
    });
    await refresh();
  });
}

async function loadMore() {
  await act(async () => {
    const r = await get<Page<Task>>(
      '/assignments?courseId=' + id.value + '&pageSize=30&page=' + (page.value + 1),
    );
    page.value++;
    tasks.value.push(...r.items);
    more.value = tasks.value.length < Number(r.total);
  });
}

async function deleteCourse() {
  if (!course.value || busy.value) return;
  const accepted = await confirm(
    '删除后将一并清理本地 SQLite 中该课程及其关联作业记录，确定删除吗？',
    '删除课程',
  );
  if (!accepted || !course.value) return;
  await act(async () => {
    await del('/courses/' + id.value, { expectedVersion: course.value!.version });
    uni.showToast({ title: '课程已删除', icon: 'success' });
    go('/pages/course/list');
  });
}
</script>
<template>
  <PageFrame
    :account-only="!example"
    :title="example ? '示例课程详情' : '课程详情'"
    :demo-description="example ? '当前展示的是示例课程' : undefined"
  >
    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <template v-if="course && !error">
      <view class="card">
        <CourseHero :color="course.color" :name="course.name" :teacher="course.teacherName" />
        <view class="row">
          <text class="row-label">授课老师</text>
          <text class="row-value">{{ course.teacherName || '未填写' }}</text>
        </view>
        <view v-if="!example" class="row">
          <text class="row-label">默认提交方式</text>
          <text class="row-value">
            {{
              course.defaultSubmissionMethod
                ? methodLabels[course.defaultSubmissionMethod]
                : '其他'
            }}
          </text>
        </view>
        <view v-if="!example" class="row">
          <text class="row-label">课程说明</text>
          <text class="row-value">{{ course.description || '暂无说明' }}</text>
        </view>
      </view>

      <view class="section">
        <text class="h2">{{ example ? '示例作业' : '课程作业' }}</text>
        <text
          v-if="!example"
          class="link"
          @click="go('/pages/assignment/list?courseId=' + id + '&view=HISTORY')"
        >
          历史作业 ›
        </text>
      </view>
      <view class="card">
        <TaskCard
          v-for="(a, index) in tasks"
          :key="a.id"
          :task="a"
          :first="index === 0"
          :last="index === tasks.length - 1"
        />
        <view v-if="!tasks.length" class="empty">
          {{ course.status === 'ARCHIVED' ? '课程已归档，请查看历史作业' : '暂无尚未截止的作业' }}
        </view>
      </view>
      <button v-if="more" class="btn secondary" :loading="busy" @click="loadMore">
        加载更多作业
      </button>

      <button
        v-if="!example && course.permissions.canCreate"
        class="btn primary"
        @click="go('/pages-assignment/editor?courseId=' + id)"
      >
        <wd-icon name="add" size="18px" />
        新增本课作业
      </button>

      <template v-if="!example">
        <view class="section"><text class="h2">课程工具</text></view>
        <UiNote v-if="course.status === 'ARCHIVED'">
          课程已归档，全部保留作业可在历史入口查看。
        </UiNote>
        <view class="card">
          <view
            class="menu"
            @click="go('/pages-ai/assistant?courseId=' + id + '&intent=QUERY_ASSIGNMENTS')"
          >
            <text>AI 助手</text>
            <text class="menu-value">查询或记录这门课的作业 ›</text>
          </view>
          <view
            v-if="course.permissions.canEdit"
            class="menu"
            @click="go('/pages-course/editor?id=' + id)"
          >
            <text>编辑课程资料</text>
            <text class="menu-value">›</text>
          </view>
          <view v-if="course.permissions.canArchive" class="menu" @click="lifecycle()">
            <text>归档课程</text>
            <text class="menu-value">›</text>
          </view>
          <view v-if="course.permissions.canRestore" class="menu" @click="lifecycle(true)">
            <text>恢复课程</text>
            <text class="menu-value">›</text>
          </view>
        </view>
        <button
          v-if="course.permissions.canDelete"
          class="btn secondary delete-action"
          :disabled="busy"
          @click="deleteCourse"
        >
          删除课程
        </button>
      </template>
    </template>
  </PageFrame>
</template>
