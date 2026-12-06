import { ref, type Ref } from 'vue';
import { ApiError, idempotencyKey, token } from '../../api/client';
import { confirmAssistantDraft } from '../../api/assistant';
import type { AssistantReceipt } from '../../api/types';
import { requireLogin } from '../../composables/usePage';
import { verifiedDuplicate } from '../../api/assignmentMatch';
import type { AssignmentDecision, AssignmentMatch } from '../../api/types';
import { assignmentEstimateFields } from '../../utils/assignmentEstimate';
import type { useAssistant } from '../stores/assistant';

function receiptText(receipt: AssistantReceipt, decision?: AssignmentDecision) {
  const result = receipt.result;
  if (receipt.intent === 'IMPORT_TIMETABLE')
    return `已创建 ${result.createdCount} 门课程，跳过 ${result.skippedCount} 门。`;
  if (receipt.intent === 'CREATE_COURSE') return `课程「${result.name}」已创建。`;
  if (result.resultType === 'PENDING_REVIEW')
    return decision?.type === 'CHANGE' ? '变更已提交审核，批准后将更新原作业。' : '作业已提交审核，审核通过后才会发布。';
  if (result.resultType === 'PUBLISHED') return '作业已发布到课程。';
  if (result.resultType === 'UPDATED') return '原作业已更新。';
  return '作业已保存。';
}

export function useAssistantConfirmation(store: ReturnType<typeof useAssistant>, view: {
  error: Ref<string>;
  loadingText: Ref<string>;
  assignmentMatch: Ref<AssignmentMatch | undefined>;
  estimateText: Ref<string>;
  reference: () => { draftId?: string | null; version?: number };
  enabled: () => boolean;
  saved: () => void;
  scrollBottom: () => void;
}) {
  const lastSavedMessage = ref('');

  /** 结果未知时始终使用原请求体和凭证核验。 */
  async function confirmCreate(decision?: AssignmentDecision) {
    if (!view.enabled() || store.busy || !requireLogin()) return;
    const identity = token();
    const request = store.confirmation ??= {
      body: {
        sessionId: store.current?.sessionId,
        ...view.reference(),
        ...(decision ? { decision } : {}),
        ...(store.current?.pendingIntent === 'CREATE_ASSIGNMENT' && decision?.type !== 'CHANGE'
          ? assignmentEstimateFields(view.estimateText.value)
          : {}),
      },
      key: idempotencyKey(),
    };
    store.busy = true;
    view.error.value = '';
    view.loadingText.value = '正在确认创建结果…';
    try {
      const receipt = await confirmAssistantDraft(request.body, request.key);
      if (identity !== token()) return;
      store.confirmation = undefined;
      const id = idempotencyKey();
      store.messages.push({
        id, role: 'assistant', receipt,
        text: receiptText(receipt, request.body.decision as AssignmentDecision | undefined),
      });
      lastSavedMessage.value = receipt.intent === 'CREATE_ASSIGNMENT' &&
        ['SAVED', 'PUBLISHED'].includes(receipt.result.resultType) ? id : '';
      if (receipt.next) store.current = receipt.next;
      else if (store.current)
        store.current = { ...store.current, data: null, draftId: null, pendingIntent: null };
      store.touch();
      view.saved();
    } catch (error) {
      if (identity !== token()) return;
      const uncertain = !(error instanceof ApiError) ||
        ['NETWORK_ERROR', 'INTERNAL_ERROR', 'RATE_LIMITED', 'REQUEST_FAILED'].includes(error.code);
      if (!uncertain) store.confirmation = undefined;
      if (error instanceof ApiError) {
        if (error.code === 'DUPLICATE_ASSIGNMENT') view.assignmentMatch.value = verifiedDuplicate;
        if (['TARGET_VERSION_CONFLICT', 'PERMISSION_CHANGED'].includes(error.code))
          view.assignmentMatch.value = undefined;
      }
      view.error.value = uncertain
        ? '暂时无法确认是否保存成功。请点击“核验创建结果”，会使用同一凭证，不会重复创建。'
        : error.message;
    } finally {
      if (identity === token()) {
        store.busy = false;
        view.loadingText.value = '';
        view.scrollBottom();
      }
    }
  }

  return { confirmCreate, lastSavedMessage };
}
