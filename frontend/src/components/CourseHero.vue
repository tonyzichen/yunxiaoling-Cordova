<script setup lang="ts">
/** @description 展示课程标识、名称和教师信息。 */
import AppIcon from './AppIcon.vue';
defineProps<{ color: string; name: string; teacher?: string; clickable?: boolean }>();
const emit = defineEmits<{ open: [] }>();
</script>
<template>
  <view
    class="course-hero"
    :role="clickable ? 'button' : undefined"
    :aria-label="clickable ? '查看课程详情：' + name : undefined"
    @tap="clickable && emit('open')"
  >
    <view class="course-icon" :style="{ backgroundColor: color }">
      <AppIcon name="books" tone="white" :size="25" />
    </view>
    <view>
      <view class="course-heading">
        <view class="h2">{{ name }}</view>
        <slot name="badge" />
      </view>
      <view class="caption">{{ teacher || '未填写任课老师' }}</view>
    </view>
  </view>
</template>
<style scoped>
.course-heading {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.course-heading .h2 {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
