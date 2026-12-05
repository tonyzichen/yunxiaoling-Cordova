<script setup lang="ts">
/** @description 展示课程概览与当前身份。 */
import type { Course } from '../api/types';
import CourseHero from './CourseHero.vue';
import { go } from '../composables/usePage';
import { useAppMode } from '../stores/appMode';
defineProps<{ course: Course; demo?: boolean }>();
const appMode = useAppMode();
</script>
<template>
  <view class="card" @click="go('/pages/course/detail?id=' + course.id)">
    <CourseHero :color="course.color" :name="course.name" :teacher="course.teacherName">
      <template #badge>
        <text
          class="tag course-role"
          :class="!demo && course.myRole === 'OWNER' ? 'orange' : 'blue'"
        >
          {{
            demo
              ? '示例'
              : course.myRole === 'OWNER'
                ? course.everShareable
                  ? '创建者'
                  : '仅自己'
                : course.myRole === 'ADMIN'
                  ? '管理员'
                  : '普通成员'
          }}
        </text>
      </template>
    </CourseHero>
    <view class="row">
      <text class="row-label">未完成作业</text>
      <text class="row-value">{{ course.pendingCount }} 项</text>
    </view>
    <view v-if="appMode.fullMode && course.everShareable" class="row">
      <text class="row-label">课程成员</text>
      <view class="row-value">
        {{ course.memberCount }} 人
        <wd-icon name="arrow-right" size="12px" color="#a4b5cb" />
      </view>
    </view>
  </view>
</template>
<style scoped>
.course-role {
  flex-shrink: 0;
  margin-top: 2px;
  white-space: nowrap;
}
</style>
