<script setup lang="ts">
import { ref } from 'vue';
import { useSession } from '../../stores/session';
import { go } from '../../composables/usePage';
import PageFrame from '../../components/PageFrame.vue';
import ConsentCheckbox from '../../components/ConsentCheckbox.vue';
import { afterLogin } from '../../session/navigation';

const mode = ref<'login' | 'register'>('login');
const username = ref('');
const password = ref('');
const nickname = ref('');
const withDemoData = ref(true);
const agreed = ref(true);
const busy = ref(false);
const error = ref('');

const session = useSession();

async function ensureConsent(): Promise<boolean> {
  if (agreed.value) return true;
  const accepted = await new Promise<boolean>((resolve) =>
    uni.showModal({
      title: '用户协议与本地存储说明',
      content: '云小铃将数据存储在设备本地 SQLite 数据库中，是否同意《用户协议》和《隐私政策》并继续？',
      confirmText: '同意继续',
      cancelText: '暂不同意',
      confirmColor: '#247aff',
      success: (r) => resolve(r.confirm),
      fail: () => resolve(false),
    }),
  );
  if (accepted) agreed.value = true;
  return accepted;
}

async function submitForm() {
  if (busy.value) return;
  error.value = '';
  try {
    if (!(await ensureConsent())) return;
    busy.value = true;
    if (mode.value === 'login') {
      afterLogin(await session.loginLocal(username.value, password.value));
    } else {
      afterLogin(
        await session.registerLocal(
          username.value,
          password.value,
          nickname.value,
          withDemoData.value,
        ),
      );
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : '操作未完成，请重试';
  } finally {
    busy.value = false;
  }
}

async function demoLogin() {
  if (busy.value) return;
  error.value = '';
  try {
    if (!(await ensureConsent())) return;
    busy.value = true;
    afterLogin(await session.loginDemo());
  } catch (e) {
    error.value = e instanceof Error ? e.message : '演示账号初始化失败，请重试';
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <PageFrame title="账号登录" :show-demo="false">
    <view class="welcome">
      <image class="logo" src="/static/art/logo.png" mode="aspectFit" />
      <view class="h1">云小铃 · 移动作业助手</view>
      <view class="muted">Cordova 本地 SQLite 存储 · 离线可用 · 原生截止提醒</view>
    </view>

    <view class="card auth-card">
      <view class="tabs auth-tabs">
        <view class="tab" :class="{ active: mode === 'login' }" @click="mode = 'login'; error = ''">
          账号登录
        </view>
        <view class="tab" :class="{ active: mode === 'register' }" @click="mode = 'register'; error = ''">
          注册本地账号
        </view>
      </view>

      <view class="field">
        <text class="label">账号 / 学号</text>
        <input
          v-model="username"
          class="input"
          placeholder="请输入账号或学号（如 20231001）"
          maxlength="32"
        />
      </view>

      <view v-if="mode === 'register'" class="field">
        <text class="label">昵称（选填）</text>
        <input v-model="nickname" class="input" placeholder="如：张同学" maxlength="24" />
      </view>

      <view class="field">
        <text class="label">密码</text>
        <input
          v-model="password"
          class="input"
          password
          placeholder="请输入至少 4 位本地密码"
          maxlength="32"
        />
      </view>

      <view v-if="mode === 'register'" class="seed-row">
        <text class="caption">同时初始化示例课程与作业，方便快速上手</text>
        <wd-switch v-model="withDemoData" size="18px" />
      </view>

      <view class="login-consent">
        <ConsentCheckbox v-model="agreed">
          我已阅读并同意
          <text class="link" @tap.stop="go('/pages-profile/privacy?policy=terms')">《用户协议》</text>
          和
          <text class="link" @tap.stop="go('/pages-profile/privacy?policy=privacy')">
            《隐私政策》
          </text>
        </ConsentCheckbox>
      </view>

      <view v-if="error" class="note orange">{{ error }}</view>

      <button class="btn primary" :loading="busy" @tap="submitForm">
        {{ mode === 'login' ? '登录本地账号' : '注册并进入云小铃' }}
      </button>

      <view class="divider">或直接验收体验</view>

      <button class="btn demo-btn" :loading="busy" @tap="demoLogin">
        一键演示登录（预置课程与作业）
      </button>
    </view>

    <view class="action-caption">
      所有账号、课程、作业和提醒配置均持久化保存在本机 SQLite 数据库中。
    </view>
  </PageFrame>
</template>
<style scoped>
.welcome {
  text-align: center;
  padding: 4px 0 12px;
}
.logo {
  width: 78px;
  height: 78px;
  display: block;
  margin: 0 auto 8px;
}
.welcome .h1 {
  font-size: 22px;
  margin: 4px 0 6px;
}
.welcome .muted {
  text-align: center;
  font-size: 13px;
  color: #657791;
}
.auth-card {
  padding: 18px;
}
.auth-tabs {
  margin-bottom: 14px;
}
.field {
  margin-bottom: 12px;
}
.label {
  display: block;
  font-size: 13px;
  color: #4f637f;
  margin-bottom: 6px;
  font-weight: 600;
}
.input {
  width: 100%;
  box-sizing: border-box;
  min-height: 44px;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid #d7e4f4;
  background: #f7fbff;
  font-size: 15px;
  color: #17284c;
}
.seed-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 8px 0 12px;
}
.login-consent {
  margin: 10px 2px 12px;
  color: #657791;
}
.login-consent .link {
  font-size: inherit;
}
.divider {
  text-align: center;
  font-size: 12px;
  color: #8b9fba;
  margin: 12px 0;
}
.demo-btn {
  background: #edf4ff;
  color: #1669ef;
  border: 1px solid #c9dfff;
  font-weight: 700;
}
</style>
