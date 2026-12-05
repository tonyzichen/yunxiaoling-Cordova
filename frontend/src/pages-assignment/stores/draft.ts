/** @description 按身份维护手动作业草稿和重试凭证。 */
import { defineStore } from 'pinia';
import type { Draft } from '../../api/types';
import { bindDraftLifetime, draftRequestKey } from '../../stores/draftLifetime';

export const useDraft = defineStore('manual-draft', () => {
  const drafts = new Map<string, Draft>();
  const keys = new Map<string, string>();
  const bind = bindDraftLifetime(() => {
    drafts.clear();
    keys.clear();
  });

  function requestKey(key: string) {
    const current = draftRequestKey(keys.get(key));
    keys.set(key, current);
    return current;
  }
  function saveManual(key: string, value: Draft, account: string) {
    bind(account);
    drafts.set(key, { ...value });
  }
  function getManual(key: string, account: string) {
    bind(account);
    return drafts.get(key);
  }
  function removeManual(key: string) {
    drafts.delete(key);
    keys.delete(key);
  }

  return { saveManual, getManual, removeManual, requestKey };
});
