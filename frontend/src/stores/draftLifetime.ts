import { onScopeDispose } from 'vue';
import { idempotencyKey } from '../api/client';
import { sessionAccountId, type Invalidation } from '../session/credentials';

/** 同账号过期后保留内存草稿，退出和换号时销毁。 */
export function bindDraftLifetime(clearDrafts: () => void) {
  let account = sessionAccountId();
  function bind(id: string) {
    if (account && account !== id) clearDrafts();
    account = id;
  }
  function invalidate(reason: Invalidation) {
    if (reason === 'EXPIRED') return;
    clearDrafts();
    account = '';
  }
  uni.$on('session-cleared', invalidate);
  uni.$on('identity-changed', bind);
  onScopeDispose(() => {
    uni.$off('session-cleared', invalidate);
    uni.$off('identity-changed', bind);
  });
  return bind;
}

export function draftRequestKey(existing?: string) {
  return existing || idempotencyKey();
}
