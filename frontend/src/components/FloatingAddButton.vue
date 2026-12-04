<script setup lang="ts">
/** @description 在底部导航上方提供新增入口。 */
import { go } from '../composables/usePage';
defineProps<{ label: string; url: string }>();
</script>
<template>
  <view class="floating-add-space" aria-hidden="true" />
  <button
    class="floating-add"
    role="button"
    :aria-label="label"
    hover-class="floating-add-pressed"
    @click="go(url)"
  >
    <wd-icon name="add" size="24px" />
  </button>
</template>
<style scoped>
.floating-add-space {
  height: 64px;
}
/* 底部偏移包含 75px 导航栏、20px 间距及安全区，层级低于导航和规划弹层。 */
.floating-add {
  position: fixed;
  right: 18px;
  bottom: calc(95px + env(safe-area-inset-bottom));
  z-index: 44;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: #247aff;
  color: white;
  line-height: 1;
  box-shadow: 0 6px 18px #247aff30;
}
.floating-add::after {
  border: 0;
}
.floating-add-pressed {
  background: #1768df;
}
</style>
