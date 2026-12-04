<script setup lang="ts">
/** @description 适配 Cordova Android 与浏览器的简洁原生风格顶栏。 */
import { reactive } from 'vue';
import { onResize } from '@dcloudio/uni-app';
import { go } from '../composables/usePage';

defineProps<{ title: string; brand?: boolean; back?: boolean }>();
const emit = defineEmits<{ titletap: [] }>();
const layout = reactive({ statusBar: 0, height: 50 });

function measure() {
  const info = uni.getWindowInfo();
  layout.statusBar = info.statusBarHeight || 0;
}

function backPage() {
  if (getCurrentPages().length > 1) uni.navigateBack();
  else go('/pages/home/index');
}

measure();
onResize(measure);
</script>
<template>
  <view class="nav-wrap" :style="{ paddingTop: layout.statusBar + 'px' }">
    <view class="navigation" :style="{ height: layout.height + 'px' }">
      <button
        v-if="back"
        class="back"
        role="button"
        aria-label="返回上一页"
        hover-class="back-pressed"
        @click="backPage"
      >
        <wd-icon name="arrow-left" size="21px" />
      </button>
      <view class="nav-title" :class="{ 'brand-title': brand, 'has-back': back && !brand }">
        <text @tap="emit('titletap')">{{ title }}</text>
      </view>
      <view class="nav-action"><slot /></view>
    </view>
  </view>
</template>
<style scoped>
.nav-wrap {
  padding-top: env(safe-area-inset-top);
}
.navigation {
  display: flex;
  align-items: center;
  justify-content: space-between;
  position: relative;
  padding: 0 16px;
  gap: 8px;
}
.nav-title {
  flex: 1;
  min-width: 0;
  font-size: var(--yxl-font-nav);
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: center;
}
.nav-title.has-back {
  padding-right: 40px;
}
.brand-title {
  text-align: left;
  color: #1669ef;
  font-size: 23px;
  font-weight: 800;
  letter-spacing: -1px;
}
.back {
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  margin-left: -8px;
  padding: 0;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: #68839d;
  display: flex;
  align-items: center;
  justify-content: center;
}
.back-pressed {
  background: #dce8f4;
}
.back::after {
  border: 0;
}
.nav-action {
  flex-shrink: 0;
  display: flex;
  align-items: center;
}
.nav-action:empty {
  display: none;
}
@media (max-width: 359px) {
  .brand-title {
    font-size: 20px;
  }
}
</style>
