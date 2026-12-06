<script setup lang="ts">
/**
 * @description AI 助手中转跳板页。
 * 设计说明：AI 聊天页（/pages-ai/assistant）需要全屏沉浸式输入栏并隐藏底部 tabBar，
 * 因此放在分包页面中；正常点击底部中间 AI 入口时会经由 composables/usePage.ts 的 go() 直接
 * 跳转至 /pages-ai/assistant，本页仅作兼容直接访问 /pages/ai/index 时的兜底跳转。
 */
import { onShow } from '@dcloudio/uni-app';

onShow(() => {
  uni.switchTab({
    url: '/pages/home/index',
    success: () => uni.navigateTo({ url: '/pages-ai/assistant' }),
  });
});
</script>
<template><view class="muted">正在打开 小助手…</view></template>
