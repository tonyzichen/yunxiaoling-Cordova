<script setup lang="ts">
/** @description 展示带图标的提示内容。 */
withDefaults(defineProps<{ tone?: string; icon?: string }>(), { tone: 'blue', icon: 'secured' });
</script>
<template>
  <view class="note" :class="tone">
    <wd-icon :name="icon" size="17px" />
    <view><slot /></view>
  </view>
</template>
