/** @description 管理本地 SQLite 登录账号、会话恢复与未读消息状态。 */
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { post, get } from '../api/client';
import type { User } from '../api/types';
import {
  invalidateCredentials,
  readCredentials,
  sessionAccountId,
  token,
  writeCredentials,
} from '../session/credentials';

interface LoginResult {
  accessToken: string;
  expiresAt: string;
  user: User;
}

export const useSession = defineStore('session', () => {
  const credentials = readCredentials();
  const authenticated = ref(!!credentials);
  const user = ref(credentials?.user || null);
  const expiresAt = ref(credentials?.expiresAt);
  const unread = ref(0);
  let unreadRequest = 0;

  uni.$on('session-cleared', () => {
    authenticated.value = false;
    user.value = null;
    expiresAt.value = undefined;
    unread.value = 0;
    unreadRequest++;
  });

  function install(value: LoginResult) {
    const previous = sessionAccountId();
    writeCredentials(value);
    user.value = value.user;
    authenticated.value = true;
    expiresAt.value = value.expiresAt;
    const changed = previous !== String(value.user.id);
    if (changed) {
      unread.value = 0;
      unreadRequest++;
      uni.$emit('identity-changed', value.user.id);
    }
    if (value.user?.id) {
      void import('../services/notificationService')
        .then(({ syncAllNativeReminders }) => syncAllNativeReminders(value.user.id))
        .catch(() => {});
    }
    return !changed;
  }

  function setUser(value: User) {
    const current = readCredentials();
    if (current) install({ ...current, expiresAt: current.expiresAt || '', user: value });
  }

  async function loginLocal(username: string, password: string) {
    const result = await post<LoginResult>('/auth/login', { username, password });
    return install(result);
  }

  async function registerLocal(
    username: string,
    password: string,
    nickname?: string,
    withDemoData = false,
  ) {
    const result = await post<LoginResult>('/auth/register', {
      username,
      password,
      nickname,
      withDemoData,
    });
    return install(result);
  }

  async function loginDemo() {
    const result = await post<LoginResult>('/auth/demo-login', {});
    return install(result);
  }

  function expireIfNeeded() {
    if (authenticated.value && expiresAt.value && Date.parse(expiresAt.value) <= Date.now())
      invalidateCredentials('EXPIRED');
  }

  async function refreshUnread() {
    if (!token()) return;
    const request = ++unreadRequest;
    try {
      const result = await get<{ count: number }>('/notifications/unread-count');
      if (request === unreadRequest) unread.value = Number(result.count);
    } catch {
      // 后台轮询静默失败
    }
  }

  return {
    authenticated,
    user,
    expiresAt,
    unread,
    setUser,
    refreshUnread,
    loginLocal,
    registerLocal,
    loginDemo,
    expireIfNeeded,
    clear: () => invalidateCredentials('LOGOUT'),
  };
});
