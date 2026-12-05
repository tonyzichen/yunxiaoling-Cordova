import type { User } from '../api/types';

export interface SessionCredentials {
  accessToken: string;
  expiresAt?: string;
  user: User | null;
}

export type Invalidation = 'EXPIRED' | 'LOGOUT' | 'DISABLED';
const storageKey = 'yxl.session';
const legacyToken = 'yxl.token';
const legacyUser = 'yxl.user';
let expiredAccount = '';

export function readCredentials(): SessionCredentials | undefined {
  const stored = uni.getStorageSync(storageKey) as SessionCredentials | undefined;
  if (stored && typeof stored.accessToken === 'string' && stored.accessToken) return stored;
  const accessToken = uni.getStorageSync(legacyToken);
  if (typeof accessToken === 'string' && accessToken)
    return { accessToken, user: uni.getStorageSync(legacyUser) || null };
}

export function token(): string {
  return readCredentials()?.accessToken || '';
}

/** 重新登录期间仅在内存中保留原账号归属，供未决操作核验。 */
export function sessionAccountId(): string {
  return String(readCredentials()?.user?.id || expiredAccount);
}

export function writeCredentials(value: SessionCredentials) {
  uni.setStorageSync(storageKey, value);
  expiredAccount = '';
  uni.removeStorageSync(legacyToken);
  uni.removeStorageSync(legacyUser);
}

export function invalidateCredentials(reason: Invalidation) {
  expiredAccount = reason === 'EXPIRED' ? sessionAccountId() : '';
  uni.removeStorageSync(legacyToken);
  uni.removeStorageSync(legacyUser);
  uni.removeStorageSync(storageKey);
  uni.$emit('session-cleared', reason);
}
