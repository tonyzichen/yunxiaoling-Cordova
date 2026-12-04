<script setup lang="ts">
/** @description 统一展示加载状态、错误及重试入口。 */
defineProps<{ loading: boolean; error?: string }>();
defineEmits<{ retry: [] }>();
</script>
<template>
  <view v-if="loading" class="empty">
    <wd-loading color="#247aff" />
    <view class="muted">正在加载…</view>
  </view>
  <view v-else-if="error" class="card center">
    <view class="muted">{{ error }}</view>
    <button class="btn secondary" @click="$emit('retry')">重新加载</button>
  </view>
</template>
