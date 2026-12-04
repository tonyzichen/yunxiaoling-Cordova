<script setup lang="ts">
/** @description 统一页面导航、模式限制和底部导航。 */
import AppNavigation from './AppNavigation.vue';
import AppTabBar from './AppTabBar.vue';
import DemoStatus from './DemoStatus.vue';
import { onShow } from '@dcloudio/uni-app';
import { computed } from 'vue';
import { useSession } from '../stores/session';
import { useAppMode } from '../stores/appMode';
import { go } from '../composables/usePage';
const session = useSession();
const appMode = useAppMode();
const emit = defineEmits<{ titletap: [] }>();
const props = withDefaults(
  defineProps<{
    title?: string;
    /** 主导航索引；负数表示非 tab 页面。 */
    tab?: number;
    back?: boolean;
    description?: string;
    showDemo?: boolean;
    demoDescription?: string;
    /** 登录前隐藏页面内容和工具栏。 */
    accountOnly?: boolean;
    /** 简洁版隐藏页面内容和工具栏。 */
    fullOnly?: boolean;
  }>(),
  { tab: -1, back: true, showDemo: true },
);
const modeBlocked = computed(() => props.fullOnly && !appMode.fullMode);
const accountBlocked = computed(() => props.accountOnly && !session.authenticated);
onShow(() => {
  // #ifdef H5
  if (props.tab >= 0) uni.hideTabBar({ animation: false, fail: () => {} });
  // #endif
});
const theme = {
  colorTheme: '#247aff',
  colorTitle: '#17284c',
  colorContent: '#657791',
  colorBorderLight: '#e8f0f8',
  buttonPrimaryBgColor: '#247aff',
  buttonLargeHeight: '48px',
  buttonLargeRadius: '14px',
  fsTitle: '16px',
  fsContent: '16px',
  fsSecondary: '14px',
  fsAid: '14px',
  cellTitleFs: '16px',
  cellLabelFs: '14px',
  cellValueFs: '15px',
  cellTitleColor: '#17284c',
  pickerToolbarFs: '16px',
  pickerColumnFs: '16px',
  pickerColumnActiveFs: '16px',
  messageBoxTitleFs: '18px',
  messageBoxContentFs: '16px',
  switchSize: '19px',
};
</script>
<template>
  <wd-config-provider :theme-vars="theme">
    <view class="page-shell" :class="{ 'with-tab': tab >= 0 }">
      <view class="page-chrome">
        <AppNavigation
          :title="title || '云小铃'"
          :brand="tab >= 0"
          :back="back && tab < 0"
          @titletap="emit('titletap')"
        >
          <slot v-if="!modeBlocked && !accountBlocked" name="action" />
        </AppNavigation>
        <DemoStatus v-if="showDemo" :description="demoDescription" />
        <slot v-if="!modeBlocked && !accountBlocked" name="toolbar" />
      </view>
      <view class="page-content">
        <view v-if="modeBlocked" class="card">
          <view class="h2">该功能在完整版可用</view>
          <button class="btn secondary" @click="go('/pages/course/list')">返回课程</button>
        </view>
        <view v-else-if="accountBlocked" class="card">
          <view class="h2">登录后查看</view>
          <view class="caption">登录后即可读写你的本地 SQLite 课程与作业数据。</view>
          <button class="btn primary" @click="go('/pages/auth/login')">登录 / 演示体验</button>
        </view>
        <template v-else>
          <view v-if="description" class="muted">{{ description }}</view>
          <slot />
        </template>
      </view>
      <!-- #ifdef H5 -->
      <AppTabBar v-if="tab >= 0" :selected="tab" />
      <!-- #endif -->
    </view>
    <wd-toast />
    <wd-message-box />
  </wd-config-provider>
</template>
<style scoped>
.page-shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}
/* 页头高于页面内容，低于底部导航和规划弹层。 */
.page-chrome {
  position: sticky;
  top: 0;
  z-index: 40;
  background: #eaf5ff;
}
.page-content {
  padding: 15px 18px calc(25px + env(safe-area-inset-bottom));
  flex: 1;
}
.with-tab .page-content {
  padding-bottom: calc(112px + env(safe-area-inset-bottom));
}
</style>
