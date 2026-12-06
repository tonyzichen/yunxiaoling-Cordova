/** @description 按身份维护 AI 草稿、原图与候选。 */
import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { AiResult, AiCandidate } from '../../api/types';
import { bindDraftLifetime } from '../../stores/draftLifetime';

export const useDraft = defineStore('draft', () => {
  const result = ref<AiResult | null>(null);
  const sourceImagePath = ref('');
  const candidates = ref<AiCandidate[]>([]);
  const candidateSessionId = ref('');

  bindDraftLifetime(() => {
    result.value = null;
    sourceImagePath.value = '';
    candidates.value = [];
    candidateSessionId.value = '';
  });
  return { result, sourceImagePath, candidates, candidateSessionId };
});
