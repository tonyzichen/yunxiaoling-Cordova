<script setup lang="ts">
import { go } from '../../composables/usePage';
import PageFrame from '../../components/PageFrame.vue';
import UiNote from '../../components/UiNote.vue';

const entries = [
  { icon: 'user', title: '本地 SQLite 存储', copy: '账号、课程、作业与提醒配置全部保存在设备本地数据库，断网也可用。' },
  { icon: 'notification', title: 'Android 原生截止提醒', copy: '通过自定义 Cordova 插件预约系统通知栏定时提醒，完成作业自动撤销。' },
  { icon: 'calendar', title: '一键导出系统日历', copy: '在作业详情页可将截止时间直接写入手机系统日历。' },
  { icon: 'image', title: '拍照/选图与原生语音', copy: '通过 Cordova 相机插件与自定义语音插件辅助快速记录作业。' },
  { icon: 'secured', title: '直连个人 AI API Key', copy: '在「AI 模型设置」填入个人 Key 即可使用大模型识别，不经第三方中转。' },
];
</script>
<template>
  <PageFrame title="首次使用与本地存储说明">
    <view class="state">
      <view class="state-icon blue"><wd-icon name="secured" size="34px" /></view>
      <view class="h1">欢迎使用云小铃 Cordova 版</view>
      <view class="muted">基于 Cordova 架构、本地 SQLite 与原生插件构建。</view>
    </view>
    <button class="btn primary onboarding-start" @click="go('/pages/home/index')">返回首页</button>
    <view class="card">
      <view v-for="e in entries" :key="e.title" class="entry">
        <view class="entry-icon blue"><wd-icon :name="e.icon" size="21px" /></view>
        <view class="entry-copy">
          <view class="entry-title">{{ e.title }}</view>
          <view class="caption">{{ e.copy }}</view>
        </view>
      </view>
    </view>
    <view class="card">
      <view class="menu" @click="go('/pages-profile/ai-settings')">
        <text>前往配置 AI 模型 API Key</text>
        <text class="menu-value">›</text>
      </view>
      <view class="menu" @click="go('/pages-profile/privacy?policy=privacy')">
        <text>查看完整隐私政策</text>
        <text class="menu-value">›</text>
      </view>
    </view>
    <UiNote>所有本地数据仅存于当前设备，切换或重置账号可在「我的 → 隐私、设备与本地数据」中管理。</UiNote>
  </PageFrame>
</template>
<style scoped>
.onboarding-start {
  margin-bottom: 14px;
}
</style>
