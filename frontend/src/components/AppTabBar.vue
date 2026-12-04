<script setup lang="ts">
/** @description H5 主导航栏。 */
import AppIcon from './AppIcon.vue';
import { go } from '../composables/usePage';
defineProps<{ selected: number }>();
const tabs = [
  { label: '首页', icon: 'home', path: '/pages/home/index' },
  { label: '作业', icon: 'assignments', path: '/pages/assignment/list' },
  { label: 'AI助手', icon: 'robot', path: '/pages/ai/index' },
  { label: '课程', icon: 'courses', path: '/pages/course/list' },
  { label: '我的', icon: 'profile', path: '/pages/profile/index' },
];
</script>
<template>
  <view class="app-tabbar">
    <button
      v-for="(item, i) in tabs"
      :key="item.path"
      class="tab-item"
      role="button"
      :class="{ chosen: selected === i, 'tab-robot': i === 2 }"
      :aria-label="item.label + (selected === i ? '，当前页面' : '')"
      hover-class="tab-pressed"
      @click="selected !== i && go(item.path)"
    >
      <image
        v-if="i !== 2"
        class="tab-icon"
        :src="'/static/tabbar/' + item.icon + (selected === i ? '-selected' : '') + '.png'"
        mode="aspectFit"
      />
      <view v-else class="robot-orb"><AppIcon name="robot" tone="white" :size="26" /></view>
      <text>{{ item.label }}</text>
    </button>
  </view>
</template>
<style scoped>
/* 主导航高于页头和悬浮新增按钮，低于规划弹层。 */
.app-tabbar {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  height: calc(75px + env(safe-area-inset-bottom));
  background: white;
  border-top: 1px solid #e2edf8;
  display: flex;
  align-items: center;
  justify-content: space-around;
  padding: 4px 8px calc(4px + env(safe-area-inset-bottom));
  z-index: 45;
}
.tab-item {
  width: 20%;
  min-width: 0;
  min-height: 56px;
  margin: 0;
  padding: 4px 0;
  border: 0;
  border-radius: 12px;
  background: transparent;
  text-align: center;
  color: #98a5ba;
  font-size: var(--yxl-font-tab);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  line-height: 1.4;
  font-weight: 400;
}
.chosen {
  color: #247aff;
  font-weight: 650;
}
.tab-icon {
  width: 24px;
  height: 24px;
}
.tab-item::after {
  border: 0;
}
.tab-pressed {
  background: #edf4ff;
}
.tab-robot {
  overflow: visible;
  color: #3279ed;
  font-weight: 650;
}
.robot-orb {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-sizing: border-box;
  width: 52px;
  height: 52px;
  margin-top: -28px;
  border: 4px solid white;
  border-radius: 50%;
  background: #2b7eff;
  box-shadow: 0 5px 13px #247aff38;
}
.chosen .robot-orb {
  background: #165eea;
  box-shadow:
    0 0 0 3px #e3eeff,
    0 6px 15px #246aff42;
}
.chosen.tab-robot {
  color: #165eea;
  font-weight: 750;
}
</style>
