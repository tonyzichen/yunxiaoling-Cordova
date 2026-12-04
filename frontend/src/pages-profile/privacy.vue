<script setup lang="ts">
import { ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { post, del, token } from '../api/client';
import { useSession } from '../stores/session';
import { useAction, go, confirm } from '../composables/usePage';
import PageFrame from '../components/PageFrame.vue';
import UiNote from '../components/UiNote.vue';
import { getDeviceRuntimeInfo, type DeviceRuntimeInfo } from '../native/device';
import { getDatabaseStats } from '../db/sqlite';

const policy = ref('');
const deviceInfo = ref<DeviceRuntimeInfo>();
const dbStats = ref<{
  engine: string;
  dbName: string;
  courseCount: number;
  assignmentCount: number;
  notificationCount: number;
}>();

onLoad((q) => (policy.value = q?.policy || ''));
const { busy, act } = useAction();
const session = useSession();

async function loadDiagnostics() {
  deviceInfo.value = await getDeviceRuntimeInfo();
  dbStats.value = await getDatabaseStats(session.user?.id);
}

onShow(() => {
  if (!policy.value) void loadDiagnostics();
});

async function resetDemo() {
  if (!(await confirm('将清空当前账号的课程与作业，并重新写入一套完整的示例演示数据，是否继续？', '重置演示数据')))
    return;
  await act(async () => {
    await post('/profile/reset-demo');
    await loadDiagnostics();
    uni.$emit('business-refresh');
    uni.showToast({ title: '已重置演示数据', icon: 'success' });
  });
}

async function logout() {
  if (!(await confirm('退出后可重新登录或切换其他本地账号。', '退出登录'))) return;
  await act(async () => {
    await post('/auth/logout');
    session.clear();
    uni.reLaunch({ url: '/pages/auth/login' });
  });
}

async function remove() {
  if (
    !(await confirm(
      '删除后会立即清除本地 SQLite 中该账号的全部课程、作业、提醒与 AI 配置数据，且无法恢复，确认注销？',
      '删除本地账号',
    ))
  )
    return;
  await act(async () => {
    await del('/profile/account', { confirmed: true });
    session.clear();
    uni.reLaunch({ url: '/pages/auth/login' });
  });
}
</script>
<template>
  <PageFrame
    :account-only="!policy"
    :title="policy ? (policy === 'terms' ? '用户协议' : '隐私政策') : '隐私、设备与本地数据'"
  >
    <!-- 协议与隐私政策 -->
    <template v-if="policy">
      <view class="card read-copy">
        <view class="h2">
          {{ policy === 'terms' ? '云小铃用户协议' : '本地数据存储与权限使用说明' }}
        </view>
        <view class="space" />
        云小铃 Cordova 版是一款面向高校学生的本地化作业管理与提醒工具。你的账号信息、课程表、作业记录、完成状态、提醒配置及 AI 模型参数均保存在设备本地 SQLite 数据库（yunxiaoling.db）中，不依赖任何自建云端服务器。
        <view class="space" />
        相机与相册权限仅在你主动点击拍照或选择作业/课表截图时调用（通过 cordova-plugin-camera）；麦克风权限仅在你主动点击语音记作业时调用（通过自定义插件调起 Android 系统语音识别）。
        <view class="space" />
        系统通知与日历权限仅用于本地作业截止提醒（NotificationManager + AlarmManager）及你主动触发的一键导出日历（CalendarContract）。
        <view class="space" />
        当你主动在「AI 模型设置」填写 OpenAI 兼容 API Key 并使用 AI 助手时，你输入的文字、图片或当前待办摘要将直接发送至你本人指定的模型服务商接口；API Key 仅保存在本机 SQLite 中。
        <view class="space" />
        本应用仅辅助记录与时间规划，不代替教学平台提交作业，请以任课教师最终通知为准。
      </view>
    </template>

    <template v-else-if="session.authenticated">
      <view class="section"><text class="h2">Cordova 运行环境与 SQLite 状态</text></view>
      <view class="card">
        <view class="row">
          <text class="row-label">运行平台</text>
          <text class="row-value">{{ deviceInfo?.platform || '检测中…' }}</text>
        </view>
        <view class="row">
          <text class="row-label">设备型号 / 系统</text>
          <text class="row-value">{{ deviceInfo ? `${deviceInfo.model} (${deviceInfo.osVersion})` : '-' }}</text>
        </view>
        <view class="row">
          <text class="row-label">网络状态</text>
          <text class="row-value">{{ deviceInfo ? `${deviceInfo.online ? '在线' : '离线'} (${deviceInfo.networkType})` : '-' }}</text>
        </view>
        <view class="row">
          <text class="row-label">本地数据库引擎</text>
          <text class="row-value">{{ dbStats ? `${dbStats.engine} · ${dbStats.dbName}` : '-' }}</text>
        </view>
        <view class="row">
          <text class="row-label">已存数据统计</text>
          <text class="row-value">
            {{
              dbStats
                ? `${dbStats.courseCount} 门课程 · ${dbStats.assignmentCount} 项作业 · ${dbStats.notificationCount} 条消息`
                : '-'
            }}
          </text>
        </view>
      </view>

      <view class="section"><text class="h2">账号与本地数据操作</text></view>
      <view class="card">
        <view class="menu" @click="go('/pages-profile/ai-settings')">
          <text>AI 模型与 API Key 设置</text>
          <text class="menu-value">›</text>
        </view>
        <view class="menu" @click="go('/pages/auth/onboarding')">
          <text>首次使用与本地存储说明</text>
          <text class="menu-value">›</text>
        </view>
        <view class="menu" @click="resetDemo">
          <text>重置示例演示数据</text>
          <text class="menu-value">恢复默认课程与作业 ›</text>
        </view>
      </view>

      <UiNote>全部数据均持久化在设备本地，卸载应用或删除本地账号将清空所有记录。</UiNote>

      <button class="btn secondary" :loading="busy" @click="logout">退出登录 / 切换账号</button>
      <button class="btn secondary delete-action" :disabled="busy" @click="remove">
        删除当前本地账号与数据
      </button>
    </template>
  </PageFrame>
</template>
