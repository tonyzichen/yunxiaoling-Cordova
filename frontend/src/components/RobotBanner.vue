<script setup lang="ts">
/** @description 展示助手引导信息。 */
defineProps<{ title: string; description: string }>();
</script>
<template>
  <view class="robot-banner">
    <view class="robot-banner-copy">
      <text class="eyebrow">云小铃 · 作业助手</text>
      <view class="h1">{{ title }}</view>
      <view class="muted">{{ description }}</view>
    </view>
    <image class="robot-art" src="/static/art/robot.png" mode="aspectFit" aria-hidden="true" />
  </view>
</template>
