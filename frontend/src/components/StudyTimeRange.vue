<script setup lang="ts">
/** @description 选择学习时段的起止时间。 */
defineProps<{ start: string; end: string }>();
const emit = defineEmits<{ 'update:start': [value: string]; 'update:end': [value: string] }>();
</script>
<template>
  <view class="time-range">
    <picker mode="time" :value="start" @change="emit('update:start', String($event.detail.value))">
      <view class="time-choice">{{ start || '开始时间' }}</view>
    </picker>
    <text>至</text>
    <picker mode="time" :value="end" @change="emit('update:end', String($event.detail.value))">
      <view class="time-choice">{{ end || '结束时间' }}</view>
    </picker>
  </view>
</template>
<style scoped>
.time-range {
  display: flex;
  align-items: center;
  gap: 16rpx;
}
.time-choice {
  padding: 12rpx 16rpx;
  background: #f1f5fb;
  border-radius: 12rpx;
  color: #2c5ca7;
}
</style>
