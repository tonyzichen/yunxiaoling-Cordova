<script setup lang="ts">
import { listAssignments } from '../../api/assignments';
import { listCourseOptions } from '../../api/courses';
import { ref, computed } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { query, token } from '../../api/client';
import type { Task, Course } from '../../api/types';
import { go, usePage } from '../../composables/usePage';
import { usePagination } from '../../composables/usePagination';
import PageFrame from '../../components/PageFrame.vue';
import TaskCard from '../../components/TaskCard.vue';
import LoadState from '../../components/LoadState.vue';
import NavAddButton from '../../components/NavAddButton.vue';
import FloatingAddButton from '../../components/FloatingAddButton.vue';
import { useSession } from '../../stores/session';
import { exampleAssignments, exampleCourses } from '../../utils/exampleAssignments';
import {
  assignmentTabs,
  takeAssignmentNavigation,
  type AssignmentStatus,
} from '../../composables/assignmentNavigation';
const session = useSession();
const courses = ref<Pick<Course, 'id' | 'name'>[]>([]),
  status = ref<AssignmentStatus>('ALL'),
  courseId = ref(''),
  history = ref(false);
const { rows: tasks, page, hasMore, loadingMore, reset, first, more: append } = usePagination(
  (next) => listAssignments(currentQuery(next)),
  () => currentQuery(1),
);
const tabs = assignmentTabs;
let loadedAsGuest = false;
onLoad((q) => {
  if (!token()) return;
  courseId.value = q?.courseId || '';
  history.value = q?.view === 'HISTORY';
});
onShow(() => {
  const next = takeAssignmentNavigation();
  if (!next) return;
  status.value = next.status;
  courseId.value = token() ? next.courseId : '';
  history.value = !!token() && next.history;
  reset();
});
function currentQuery(page: number) {
  return query({
    page,
    pageSize: 30,
    status: status.value,
    courseId: courseId.value,
    view: history.value ? 'HISTORY' : 'CURRENT',
  });
}
const { loading, error, refresh } = usePage(
  async () => {
    const ticket = reset();
    if (!token()) {
      loadedAsGuest = true;
      const examples = exampleAssignments();
      courses.value = exampleCourses();
      const filters: Record<AssignmentStatus, (task: Task) => boolean> = {
        ALL: () => true,
        NOT_COMPLETED: (task) => task.isPending,
        COMPLETED: (task) => task.completionStatus === 'COMPLETED',
        DUE_SOON: (task) => task.isDueSoon,
        NEAR_DEADLINE: (task) => task.isNearDeadline,
      };
      tasks.value = examples.filter(
        (task) =>
          (!courseId.value || task.courseId === courseId.value) && filters[status.value](task),
      );
      return;
    }
    if (loadedAsGuest) {
      courseId.value = '';
      loadedAsGuest = false;
    }
    courses.value = (await listCourseOptions()).items;
    await first(ticket);
  },
  false,
  { autoRefresh: () => page.value === 1 },
);
const courseOptions = computed(() => [{ id: '', name: '全部课程' }, ...courses.value]);
async function more() {
  try {
    await append();
  } catch {
    uni.showToast({ title: '加载失败，请重试', icon: 'none' });
  }
}
</script>
<template>
  <PageFrame
    :title="history ? '历史作业' : session.authenticated ? '我的作业' : '示例作业'"
    :tab="history ? -1 : 1"
    demo-description="当前展示的是示例作业"
  >
    <template v-if="!history" #action>
      <NavAddButton label="新增作业" url="/pages-assignment/editor" />
    </template>
    <!-- 作业状态与课程筛选 -->
    <view v-if="!history" class="tabs assignment-tabs">
      <view
        v-for="t in tabs"
        :key="t[0]"
        class="tab"
        :class="{ active: status === t[0] }"
        @click="
          status = t[0];
          refresh();
        "
      >
        {{ t[1] }}
      </view>
    </view>
    <view class="filter-meta">
      <picker
        v-if="!history"
        :range="courseOptions"
        range-key="name"
        @change="
          courseId = courseOptions[Number($event.detail.value)].id;
          refresh();
        "
      >
        <view class="course-filter">
          <text>{{ courseOptions.find((c) => c.id === courseId)?.name || '全部课程' }}</text>
          <view class="course-filter-chevron" />
        </view>
      </picker>
      <text v-else>仅显示当前课程的保留历史</text>
      <button
        class="calendar-button"
        aria-label="查看作业日历"
        hover-class="calendar-button-pressed"
        @tap="go('/pages/calendar/index')"
      >
        <wd-icon name="calendar" size="20px" />
      </button>
    </view>
    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <!-- 筛选结果及空状态 -->
    <view v-if="!loading && !error" class="card">
      <TaskCard
        v-for="(task, index) in tasks"
        :key="task.id"
        :task="task"
        :first="index === 0"
        :last="index === tasks.length - 1"
      />
      <view v-if="!tasks.length" class="empty">
        <image src="/static/art/student.png" mode="aspectFit" />
        {{ history ? '暂无历史作业' : '当前筛选下暂无作业' }}
      </view>
    </view>
    <button v-if="hasMore" class="btn secondary" :loading="loadingMore" :disabled="loadingMore" @click="more">加载更多</button>
    <view class="action-caption">
      {{
        session.authenticated
          ? history
            ? '已截止或归档的作业保留原状态，个人完成操作只读。'
            : '已截止作业保留历史，无需处理。'
          : '示例作业仅供浏览。'
      }}
    </view>
    <FloatingAddButton v-if="!history" label="新增作业" url="/pages-assignment/editor" />
  </PageFrame>
</template>
<style scoped>
.filter-meta {
  align-items: center;
}
.calendar-button {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 38px;
  height: 26px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 10px;
  background: #e5f1ff;
  color: #247aff;
}
.calendar-button-pressed {
  background: #d6e9ff;
}
.course-filter {
  display: flex;
  align-items: center;
  gap: 6px;
}
.course-filter-chevron {
  width: 6px;
  height: 6px;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  transform: translateY(-2px) rotate(45deg);
}
.assignment-tabs .tab {
  flex: 1 0 auto;
  white-space: nowrap;
}
</style>
