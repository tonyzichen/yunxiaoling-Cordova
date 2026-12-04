<script setup lang="ts">
import { reactive, ref } from 'vue';
import { get, put } from '../api/client';
import { usePage, useAction } from '../composables/usePage';
import PageFrame from '../components/PageFrame.vue';
import UiNote from '../components/UiNote.vue';
import LoadState from '../components/LoadState.vue';
import type { ReminderSettings } from '../services/notificationService';
import {
  openExactAlarmSettings,
  sendNativeTestNotification,
  triggerNativeVibration,
} from '../native/yunxiaolingPlugin';

const settings = reactive<ReminderSettings>({
  onsiteEnabled: true,
  nativePushEnabled: true,
  vibrateEnabled: true,
  sharedUpdateEnabled: false,
  offsetMinutes: [180],
  timezone: 'Asia/Shanghai',
});
const ready = ref(false);
const exactAlarmRestricted = ref(false);
const { busy, act } = useAction();

const options = [
  { value: 1440, label: '提前1天' },
  { value: 180, label: '提前3小时' },
  { value: 30, label: '提前30分钟' },
];

const { loading, error, refresh } = usePage(
  async () => {
    const saved = await get<ReminderSettings>('/settings/reminders');
    Object.assign(settings, saved);
    ready.value = true;
  },
  true,
  { autoRefresh: false, refreshOnShow: false },
);

async function save() {
  await act(async () => {
    const saved = await put<ReminderSettings>('/settings/reminders', { ...settings });
    exactAlarmRestricted.value = saved.exactAlarmAllowed === false;
    uni.showToast({
      title: exactAlarmRestricted.value ? '已保存（系统限制了精确闹钟）' : '设置已保存并同步提醒',
      icon: exactAlarmRestricted.value ? 'none' : 'success',
    });
  });
}

async function grantExactAlarm() {
  const res = await openExactAlarmSettings();
  if (!res.opened) {
    uni.showToast({ title: '请在系统设置 → 应用 → 特殊权限 → 闹钟和提醒中开启', icon: 'none' });
  }
}

async function sendTest() {
  await act(async () => {
    const res = await sendNativeTestNotification({
      title: '云小铃 · 作业截止提醒测试',
      body: '自定义 Cordova 插件 (cordova-plugin-yunxiaoling) 系统通知工作正常！',
      vibrate: settings.vibrateEnabled,
    });
    uni.showToast({
      title: res.mode === 'native' ? '已发送 Android 系统通知' : '已触发浏览器测试通知',
      icon: 'success',
    });
  });
}

async function testVibrate() {
  await triggerNativeVibration(200);
  uni.showToast({ title: '已触发原生震动反馈', icon: 'none' });
}
</script>
<template>
  <PageFrame account-only title="提醒设置">
    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <template v-if="ready">
      <view class="card">
        <view class="setting">
          <view>
            <text class="bold">Android 系统通知栏定时提醒</text>
            <view class="caption">通过自定义 Cordova 插件调用 AlarmManager 定时弹窗提醒。</view>
          </view>
          <wd-switch v-model="settings.nativePushEnabled" size="20px" />
        </view>
        <view class="setting">
          <view>
            <text class="bold">紧急截止震动反馈</text>
            <view class="caption">新增 24 小时内作业或通知到达时触发原生震动。</view>
          </view>
          <wd-switch v-model="settings.vibrateEnabled" size="20px" />
        </view>
        <view class="setting">
          <view>
            <text class="bold">站内消息记录</text>
            <view class="caption">在本地 SQLite 消息中心保留截止提醒记录。</view>
          </view>
          <wd-switch v-model="settings.onsiteEnabled" size="20px" />
        </view>
      </view>

      <view class="section"><text class="h2">提前提醒时间</text></view>
      <view class="card">
        <view class="tabs">
          <view
            v-for="o in options"
            :key="o.value"
            class="tab"
            :class="{ active: settings.offsetMinutes[0] === o.value }"
            @click="settings.offsetMinutes = [o.value]"
          >
            {{ o.label }}
          </view>
        </view>
        <view class="hint">保存后会自动为全部未完成作业重新注册 Android 系统定时提醒。</view>
        <view class="row">
          <text class="row-label">时区</text>
          <text class="row-value">北京时间 UTC+8</text>
        </view>
      </view>

      <view
        v-if="exactAlarmRestricted"
        class="note orange"
        style="margin-bottom: 10px"
        @click="grantExactAlarm"
      >
        系统未授予精确提醒权限，提醒可能延迟几分钟；点击前往系统「闹钟和提醒」开启 ›
      </view>
      <UiNote>作业标记完成、删除或超过截止时间后，插件会自动取消对应的系统定时闹钟。</UiNote>

      <button class="btn primary" :loading="busy" @click="save">保存并同步本地提醒</button>
      <view class="test-row">
        <button class="btn secondary test-btn" :disabled="busy" @click="sendTest">发送测试通知</button>
        <button class="btn secondary test-btn" :disabled="busy" @click="testVibrate">测试震动</button>
      </view>
    </template>
  </PageFrame>
</template>
<style scoped>
.test-row {
  display: flex;
  gap: 10px;
  margin-top: 8px;
}
.test-btn {
  flex: 1;
  margin: 0;
}
</style>
