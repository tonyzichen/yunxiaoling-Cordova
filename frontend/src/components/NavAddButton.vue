<script setup lang="ts">
/** @description 提供导航栏中的新增入口。 */
import { go } from '../composables/usePage';
defineProps<{ label: string; url: string }>();
</script>
<template>
  <button
    class="nav-add"
    role="button"
    :aria-label="label"
    hover-class="nav-add-pressed"
    @click="go(url)"
  >
    <view class="nav-add-face">
      <wd-icon name="add" size="16px" />
      <text>{{ label }}</text>
    </view>
  </button>
</template>
<style scoped>
.nav-add {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 44px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: white;
  font-size: 14px;
  font-weight: 650;
  line-height: 20px;
  white-space: nowrap;
}
.nav-add::after {
  border: 0;
}
.nav-add-face {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 32px;
  padding: 0 8px;
  border-radius: 8px;
  background: #247aff;
}
.nav-add-pressed .nav-add-face {
  background: #1768df;
}
</style>
