<script setup lang="ts">
/** @description 统一渲染应用图标。 */
withDefaults(defineProps<{ name: string; tone?: string; size?: number }>(), {
  tone: 'blue',
  size: 21,
});
</script>
<template>
  <image
    :src="'/static/icons/' + name + '-' + tone + '.png'"
    mode="aspectFit"
    :style="{ width: size + 'px', height: size + 'px', flexShrink: 0, display: 'block' }"
  />
</template>
