<script setup lang="ts">
import { ref } from 'vue';
import { get, query, token } from '../../api/client';
import type { Course, Page } from '../../api/types';
import { usePage, go } from '../../composables/usePage';
import PageFrame from '../../components/PageFrame.vue';
import CourseCard from '../../components/CourseCard.vue';
import LoadState from '../../components/LoadState.vue';
import NavAddButton from '../../components/NavAddButton.vue';
import FloatingAddButton from '../../components/FloatingAddButton.vue';
import { useSession } from '../../stores/session';
import { exampleCourses } from '../../utils/exampleAssignments';

const session = useSession();
const demoCourses = exampleCourses();
const courses = ref<Course[]>([]);
const archived = ref(false);
const hasMore = ref(false);
const page = ref(1);

async function load(append = false) {
  const requestedPage = page.value;
  const r = await get<Page<Course>>(
    '/courses?' +
      query({
        status: archived.value ? 'ARCHIVED' : 'ACTIVE',
        page: requestedPage,
        pageSize: 30,
      }),
  );
  if (requestedPage !== page.value) return;
  courses.value = append ? [...courses.value, ...r.items] : r.items;
  hasMore.value = courses.value.length < Number(r.total);
}

const { loading, error, refresh } = usePage(
  async () => {
    page.value = 1;
    if (token()) await load();
  },
  false,
  { autoRefresh: () => page.value === 1 },
);

async function more() {
  page.value++;
  try {
    await load(true);
  } catch {
    page.value--;
    uni.showToast({ title: '加载失败，请重试', icon: 'none' });
  }
}
</script>
<template>
  <PageFrame title="我的课程" :tab="3" demo-description="当前展示的是示例课程">
    <template #action>
      <NavAddButton label="新增课程" url="/pages-course/editor" />
    </template>

    <view v-if="session.authenticated" class="card">
      <view class="spread">
        <text class="link" @click="go('/pages-assignment/study-schedule?view=course')">
          我的课表与作业时间表
        </text>
        <button class="join-course" @click="go('/pages-ai/planned')">AI 导入课表</button>
      </view>
    </view>

    <view class="section">
      <view class="course-section-title">
        <text class="h2">
          {{ !session.authenticated ? '示例课程' : archived ? '已归档' : '正在学习' }}
        </text>
        <text class="caption">
          · {{ session.authenticated ? courses.length : demoCourses.length }} 门
        </text>
      </view>
    </view>

    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <template v-if="!session.authenticated">
      <CourseCard v-for="course in demoCourses" :key="course.id" :course="course" demo />
    </template>
    <template v-else-if="!loading && !error">
      <CourseCard v-for="c in courses" :key="c.id" :course="c" />
      <view v-if="!courses.length" class="card empty">
        <image src="/static/art/student.png" mode="aspectFit" />
        {{ archived ? '暂无归档课程' : '点击右上角新增课程，开始记录本学期作业吧' }}
      </view>
      <button v-if="hasMore" class="btn secondary" @click="more">加载更多</button>
    </template>

    <view v-if="session.authenticated" class="card">
      <view
        class="menu"
        @click="
          archived = !archived;
          refresh();
        "
      >
        <text>{{ archived ? '返回正在学习的课程' : '查看已归档课程' }}</text>
        <text class="menu-value">›</text>
      </view>
    </view>

    <FloatingAddButton
      v-if="session.authenticated"
      label="新增课程"
      url="/pages-course/editor"
    />
  </PageFrame>
</template>
<style scoped>
.course-section-title {
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.join-course {
  margin: 0;
  padding: 6px 14px;
  border-radius: 999px;
  border: 1px solid #cce0ff;
  background: #edf4ff;
  color: #1669ef;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
}
.join-course::after {
  border: 0;
}
</style>
