/** @description 维护仅存于内存的助手会话与确认凭证。 */
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { sessionAccountId, type Invalidation } from '../../session/credentials';
import type { AssistantTurn, AssistantReceipt, QueryResult, AssistantIntent } from '../../api/types';

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  image?: string;
  query?: QueryResult;
  receipt?: AssistantReceipt;
}
// 对话、截图和语音只保存在内存中，不写入本地存储。
export const useAssistant = defineStore('assistant', () => {
  const messages = ref<AssistantMessage[]>([]);
  const current = ref<AssistantTurn>();
  const input = ref('');
  const entryCard = ref('NONE');
  const intentHint = ref<AssistantIntent | null>(null);
  const sourceUiHint = ref('NONE');
  const courseId = ref('');
  const lastActive = ref(0);
  const owner = ref('');
  const confirmation = ref<{ body: Record<string, unknown>; key: string }>();
  const busy = ref(false);
  const retryRequest = ref<{ body: Record<string, unknown>; showReply: boolean }>();
  const switchRequest = ref<Record<string, unknown>>();
  function reset() {
    messages.value = [];
    current.value = undefined;
    input.value = '';
    entryCard.value = 'NONE';
    intentHint.value = null;
    sourceUiHint.value = 'NONE';
    courseId.value = '';
    lastActive.value = 0;
    confirmation.value = undefined;
    retryRequest.value = undefined;
    switchRequest.value = undefined;
    busy.value = false;
    owner.value = sessionAccountId();
  }
  function resume() {
    const expired = !!lastActive.value && Date.now() - lastActive.value >= 20 * 60 * 1000;
    // 会话过期后保留未决确认凭证，以便通过幂等请求取回结果。
    if (owner.value !== sessionAccountId()) reset();
    else if (expired) {
      const unresolved = confirmation.value;
      reset();
      confirmation.value = unresolved;
    }
    owner.value = sessionAccountId();
    return expired;
  }
  function touch() {
    lastActive.value = Date.now();
  }
  uni.$on('session-cleared', (reason: Invalidation) => {
    if (reason === 'EXPIRED') busy.value = false;
    else reset();
  });
  uni.$on('identity-changed', reset);
  return {
    messages,
    current,
    input,
    entryCard,
    intentHint,
    sourceUiHint,
    courseId,
    lastActive,
    owner,
    confirmation,
    retryRequest,
    switchRequest,
    busy,
    reset,
    resume,
    touch,
  };
});
