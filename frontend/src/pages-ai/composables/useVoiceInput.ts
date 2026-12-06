/** @description 通过自定义 Cordova 插件 (cordova-plugin-yunxiaoling) 实现 Android 原生语音转文字输入。 */
import { computed, ref } from 'vue';
import { onHide, onShow, onUnload } from '@dcloudio/uni-app';
import { recognizeNativeSpeech, stopNativeSpeech } from '../../native/yunxiaolingPlugin';

export type VoiceTouchEvent = {
  touches: ArrayLike<{ identifier: number; clientY: number }>;
  changedTouches?: ArrayLike<{ identifier: number; clientY: number }>;
};

export function useVoiceInput(options: {
  canStart: () => boolean;
  onText: (text: string) => Promise<void>;
  onError: (message: string, stage: 'recording' | 'transcription') => void;
}) {
  const phase = ref<'idle' | 'starting' | 'recording' | 'stopping' | 'transcribing'>('idle');
  const elapsed = ref(0);
  let visible = true;
  let disposed = false;
  let generation = 0;

  async function start() {
    if (phase.value !== 'idle' || !options.canStart()) return;
    const ticket = ++generation;
    phase.value = 'recording';
    elapsed.value = 0;
    try {
      const text = await recognizeNativeSpeech('请说出要记录的作业或想查询的问题');
      if (ticket !== generation || !visible || disposed) return;
      phase.value = 'idle';
      if (!text) {
        options.onError('未识别到有效语音内容，请重试', 'transcription');
        return;
      }
      await options.onText(text);
    } catch (e) {
      if (ticket !== generation || !visible || disposed) return;
      phase.value = 'idle';
      const msg = e instanceof Error ? e.message : '语音识别失败，请改用文字输入';
      if (msg !== '语音输入已取消') {
        options.onError(msg, 'recording');
      }
    } finally {
      if (ticket === generation) phase.value = 'idle';
    }
  }

  function finish() {
    if (phase.value === 'recording') {
      void stopNativeSpeech();
    }
  }

  function cancel() {
    generation++;
    phase.value = 'idle';
    void stopNativeSpeech();
  }

  function holdStart() {
    return start();
  }

  function holdEnd() {
    // Android RecognizerIntent 为系统交互弹窗，松手不强行中断等待结果
  }

  onShow(() => {
    visible = true;
  });
  onHide(() => {
    visible = false;
    cancel();
  });
  onUnload(() => {
    disposed = true;
    visible = false;
    cancel();
  });

  return {
    phase,
    elapsed,
    active: computed(() => phase.value !== 'idle'),
    canRetry: computed(() => false),
    start,
    finish,
    cancel,
    holdStart,
    holdEnd,
    discardRecording: () => {},
    retry: () => start(),
  };
}
