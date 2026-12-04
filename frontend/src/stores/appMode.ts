/** @description Cordova 个人版默认开放完整学习与 AI 助手能力。 */
import { defineStore } from 'pinia';
import { computed } from 'vue';
import type { AssignmentAction } from '../api/types';
import { useSession } from './session';

export const useAppMode = defineStore('appMode', () => {
  const session = useSession();
  const fullMode = computed(() => session.authenticated);

  function refresh() {
    return Promise.resolve();
  }

  function toggleMode() {
    return 'FULL' as const;
  }

  function allowsAssignmentCreation(_action?: AssignmentAction) {
    return true;
  }

  return { fullMode, refresh, toggleMode, allowsAssignmentCreation };
});
