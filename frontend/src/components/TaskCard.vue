<script setup lang="ts">
/** @description 展示作业状态与截止时间。 */
import AppIcon from './AppIcon.vue';
import { computed } from 'vue';
import type { Task } from '../api/types';
import { go } from '../composables/usePage';
import { deadlineLabel } from '../utils/time';
const props = defineProps<{ task: Task; reference?: boolean; first?: boolean; last?: boolean }>();
const status = computed(() =>
  props.task.isArchived
    ? '课程已归档'
    : props.task.isExpired
      ? '已截止'
      : props.task.completionStatus === 'COMPLETED'
        ? '已完成'
        : props.task.isNearDeadline
          ? '一天内'
          : props.task.isDueSoon
            ? '三天内'
            : '未完成',
);
const statusTone = computed(() =>
  props.task.isExpired || props.task.isArchived
    ? 'gray'
    : props.task.completionStatus === 'COMPLETED'
      ? 'green'
      : props.task.isNearDeadline
        ? 'red'
        : props.task.isDueSoon
          ? 'orange'
          : 'blue',
);
</script>
<template>
  <view
    class="task"
    :class="{ 'task-first': first, 'task-last': last }"
    @click="go('/pages/assignment/detail?id=' + task.id)"
  >
    <view class="task-main">
      <view class="course-icon" :style="{ backgroundColor: task.courseColor }">
        <AppIcon name="list" tone="white" :size="25" />
      </view>
      <view class="task-copy">
        <view class="task-heading">
          <view class="task-title">{{ task.title }}</view>
          <text class="tag task-status" :class="statusTone">{{ status }}</text>
        </view>
        <view class="task-meta">
          <template v-if="task.courseName">
            <text class="task-course">{{ task.courseName }}</text>
            <text class="task-separator">·</text>
          </template>
          <text class="task-due">{{ deadlineLabel(task.dueAt, task.asOf) }}</text>
        </view>
      </view>
    </view>
    <view v-if="reference" class="task-refs">来源：我的作业 · #{{ task.id }}</view>
  </view>
</template>
