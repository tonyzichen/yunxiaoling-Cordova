<script setup lang="ts">
/** @description 提示访客当前查看的是示例数据。 */
import { useSession } from '../stores/session';
import { go } from '../composables/usePage';

const session = useSession();
defineProps<{ description?: string }>();
</script>

<template>
  <view v-if="!session.authenticated" class="demo-status">
    <view class="demo-copy">
      <text class="demo-label">演示模式 · 未登录</text>
      <text v-if="description" class="demo-description">{{ description }}</text>
    </view>
    <button class="demo-login" role="button" @tap="go('/pages/auth/login')">立即登录</button>
  </view>
</template>

<style scoped>
.demo-status {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px 4px 12px;
  margin: 0 18px;
  border: 1px solid #f2c4c7;
  border-radius: 10px;
  background: #ffeded;
  color: #8e272c;
  font-size: 13px;
  line-height: 1.5;
}
.demo-copy {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  gap: 2px 8px;
  min-width: 0;
}
.demo-label {
  font-weight: 700;
}
.demo-description {
  font-size: 12px;
}
.demo-login {
  flex-shrink: 0;
  min-height: 36px;
  margin: 0;
  padding: 0 10px;
  border: 1px solid #e2a5aa;
  border-radius: 8px;
  background: #fff;
  color: inherit;
  font-size: 13px;
  line-height: 34px;
  white-space: nowrap;
}
.demo-login::after {
  border: 0;
}
</style>
