import type { Ref } from 'vue';
import { ApiError, idempotencyKey, token } from '../../api/client';
import { sendAssistantTurn } from '../../api/assistant';
import { requireLogin } from '../../composables/usePage';
import type { useAssistant } from '../stores/assistant';

type Action = 'MESSAGE' | 'IMAGE' | 'SELECT_CANDIDATE' | 'REVIEW' | 'DISCARD';
type TurnInput = Record<string, unknown> & { action: Action };

export function useAssistantConversation(store: ReturnType<typeof useAssistant>, view: {
  error: Ref<string>;
  loadingText: Ref<string>;
  hydrate: () => void;
  scrollBottom: () => void;
  askForTimetableImage: () => void;
}) {
  function cancelRetry() {
    store.retryRequest = undefined;
  }

  async function sendRequest(body: Record<string, unknown>, showReply: boolean, intent: Record<string, unknown>) {
    if (store.busy || !requireLogin()) return;
    const identity = token();
    store.busy = true;
    view.error.value = '';
    store.retryRequest = { body, showReply };
    try {
      const result = await sendAssistantTurn(body);
      if (identity !== token()) return;
      cancelRetry();
      if (result.status === 'SWITCH_REQUIRED') {
        store.switchRequest = intent;
        store.messages.push({ id: idempotencyKey(), role: 'assistant', text: result.reply });
        store.touch();
        return result;
      }
      store.current = result;
      store.touch();
      view.hydrate();
      if (showReply) {
        store.messages.push({
          id: idempotencyKey(), role: 'assistant', text: result.reply, query: result.query,
        });
        if (result.status === 'ASK_IMAGE') {
          view.askForTimetableImage();
          store.messages.push({
            id: idempotencyKey(), role: 'assistant', text: '点击输入栏的图片按钮选择课程表截图。',
          });
        }
      }
      return result;
    } catch (error) {
      if (identity !== token()) return;
      view.error.value = error instanceof Error ? error.message : '请求未完成，请重试';
      if (error instanceof ApiError && error.code === 'CONVERSATION_EXPIRED') {
        store.current = undefined;
        cancelRetry();
        view.error.value += '。已保留输入文字，请重新发送；旧草稿需重新识别。';
      }
    } finally {
      if (identity === token()) {
        store.busy = false;
        view.loadingText.value = '';
        view.scrollBottom();
      }
    }
  }

  function call(input: TurnInput, showReply = true) {
    const body = {
      ...input,
      sessionId: store.current?.sessionId,
      consent: true,
      requestId: input.requestId || idempotencyKey(),
      entryCard: store.entryCard,
      intentHint: store.intentHint,
      sourceUiHint: store.sourceUiHint,
      ...(store.courseId ? { courseId: store.courseId } : {}),
    };
    return sendRequest(body, showReply, input);
  }

  async function retry() {
    const pending = store.retryRequest;
    if (!pending) return;
    const result = await sendRequest(pending.body, pending.showReply, pending.body);
    if (result && result.status !== 'SWITCH_REQUIRED') store.input = '';
  }

  return { call, retry, cancelRetry };
}
