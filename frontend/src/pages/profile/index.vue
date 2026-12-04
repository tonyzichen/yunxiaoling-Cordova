<script setup lang="ts">
const ui = uni;
import { ref } from 'vue';
import { get, put, token } from '../../api/client';
import type { User } from '../../api/types';
import { useSession } from '../../stores/session';
import { usePage, useAction, go } from '../../composables/usePage';
import PageFrame from '../../components/PageFrame.vue';
import LoadState from '../../components/LoadState.vue';
import { exampleAssignments } from '../../utils/exampleAssignments';
import type { AiSettings } from '../../services/aiSettingsService';

const session = useSession();
const overview = ref<{ label: string; count: number; status: string }[]>([]);
const aiConfigured = ref(false);
const aiModelLabel = ref('未配置 API Key');
const about =
  '云小铃 Cordova V1.0.0 · 基于 Cordova 架构、本地 SQLite 数据库与自定义原生插件实现的校园作业管理与智能提醒应用。';
const { act } = useAction();

const { loading, error, refresh } = usePage(async () => {
  if (!token()) {
    const tasks = exampleAssignments();
    overview.value = [
      { label: '已完成', count: tasks.filter((task) => !task.isPending).length, status: 'COMPLETED' },
      { label: '待完成', count: tasks.filter((task) => task.isPending).length, status: 'NOT_COMPLETED' },
      { label: '三天内截止', count: tasks.filter((task) => task.isDueSoon).length, status: 'DUE_SOON' },
    ];
    return;
  }
  const [me, aiCfg] = await Promise.all([
    get<User>('/auth/me'),
    get<AiSettings>('/settings/ai'),
  ]);
  session.setUser(me);
  aiConfigured.value = aiCfg.configured;
  aiModelLabel.value = aiCfg.configured ? aiCfg.chatModel : '未配置 API Key';
  session.refreshUnread();
}, false);

function edit() {
  uni.showModal({
    title: '编辑个人资料',
    editable: true,
    placeholderText: '输入昵称',
    content: session.user?.nickname || '',
    success: async (r) => {
      if (r.confirm && r.content?.trim())
        await act(async () => {
          session.setUser(await put<User>('/profile', { nickname: r.content!.trim() }));
        });
    },
  });
}
</script>
<template>
  <PageFrame title="我的" :tab="4" demo-description="学习概览基于示例作业">
    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <!-- 访客示例概览 -->
    <template v-if="!session.authenticated">
      <view class="section"><text class="h2">示例学习概览</text></view>
      <view class="stats">
        <view
          v-for="item in overview"
          :key="item.status"
          class="stat"
          role="button"
          @tap="go('/pages/assignment/list?status=' + item.status)"
        >
          <text class="stat-number">{{ item.count }}</text>
          <text class="stat-label">{{ item.label }}</text>
        </view>
      </view>
      <view class="card">
        <view class="menu" @click="go('/pages/calendar/index')">
          <text>作业日历</text>
          <text class="menu-value">›</text>
        </view>
      </view>
      <view class="section"><text class="h2">使用信息</text></view>
      <view class="card">
        <view class="menu" @click="go('/pages-profile/privacy?policy=terms')">
          <text>用户协议</text>
          <text class="menu-value">›</text>
        </view>
        <view class="menu" @click="go('/pages-profile/privacy?policy=privacy')">
          <text>隐私政策</text>
          <text class="menu-value">›</text>
        </view>
        <view
          class="menu"
          @click="ui.showModal({ title: '关于云小铃', content: about, showCancel: false })"
        >
          <text>关于云小铃</text>
          <text class="menu-value">V1.0.0 ›</text>
        </view>
      </view>
      <button class="btn primary" @click="go('/pages/auth/login')">登录 / 一键演示体验</button>
    </template>

    <!-- 账号资料与个人工具 -->
    <template v-else-if="session.user">
      <view class="card">
        <view class="profile">
          <view class="avatar large blue">{{ session.user.nickname.slice(0, 1) }}</view>
          <view>
            <view class="h1">{{ session.user.nickname }}</view>
            <view class="caption">Cordova SQLite 本地数据已就绪</view>
          </view>
        </view>
        <view class="menu" @click="edit">
          <text>编辑个人资料</text>
          <text class="menu-value">修改昵称 ›</text>
        </view>
      </view>

      <view class="card">
        <view class="menu" @click="go('/pages-profile/ai-settings')">
          <text>AI 模型设置（API Key）</text>
          <text class="menu-value" :class="{ 'ai-ready': aiConfigured }">
            {{ aiModelLabel }} ›
          </text>
        </view>
        <view class="menu" @click="go('/pages-profile/settings')">
          <text>提醒设置（原生通知）</text>
          <wd-icon name="notification" color="#9aaabc" size="17px" />
        </view>
        <view class="menu" @click="go('/pages-profile/notifications')">
          <text>消息中心</text>
          <view class="menu-value">
            {{ session.unread }} 条未读
            <wd-icon name="chat" size="16px" />
          </view>
        </view>
        <view class="menu" @click="go('/pages/calendar/index')">
          <text>作业日历</text>
          <wd-icon name="calendar" color="#9aaabc" size="17px" />
        </view>
        <view class="menu" @click="go('/pages-profile/privacy')">
          <text>隐私、设备与本地数据</text>
          <wd-icon name="secured" color="#9aaabc" size="17px" />
        </view>
      </view>

      <view class="card">
        <view class="menu" @click="go('/pages-profile/privacy?policy=privacy')">
          <text>用户协议与隐私政策</text>
          <text class="menu-value">›</text>
        </view>
        <view
          class="menu"
          @click="
            ui.showModal({
              title: '关于云小铃',
              content: about,
              showCancel: false,
            })
          "
        >
          <text>关于云小铃</text>
          <text class="menu-value">Cordova V1.0.0 ›</text>
        </view>
      </view>
      <image class="profile-art" src="/static/art/student.png" mode="aspectFit" />
      <view class="action-caption">把作业记清楚，把时间留给认真学习。</view>
    </template>
  </PageFrame>
</template>
<style scoped>
.ai-ready {
  color: #1669ef;
  font-weight: 600;
}
</style>
