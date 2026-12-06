<script setup lang="ts">
import type { useVoiceInput, VoiceTouchEvent } from '../composables/useVoiceInput';

defineProps<{
  keyboardOpen: boolean;
  voiceActive: boolean;
  voiceMode: boolean;
  voiceCancelPending: boolean;
  phase: ReturnType<typeof useVoiceInput>['phase']['value'];
  elapsed: number;
  disabled: boolean;
  locked: boolean;
  choosing: boolean;
}>();

const input = defineModel<string>('input', { required: true });
const focused = defineModel<boolean>('focused', { required: true });
const emit = defineEmits<{
  'voice-toggle': [];
  'voice-start': [event: VoiceTouchEvent];
  'voice-move': [event: VoiceTouchEvent];
  'voice-end': [event: VoiceTouchEvent];
  'voice-cancel': [];
  'keyboard-change': [height: number];
  'choose-image': [];
  send: [];
}>();
function keyboardChange(event: { detail: { height: number } }) {
  emit('keyboard-change', event.detail.height || 0);
}
</script>

<template>
  <view
    class="assistant-composer"
    :class="{ 'keyboard-open': keyboardOpen }"
  >
    <view v-if="voiceActive" class="recording-status">
      <text>
        {{
          phase === 'recording'
            ? voiceCancelPending
              ? '松开手指，取消录音'
              : '正在录音 ' + elapsed + 's / 60s · 上滑取消'
            : phase === 'transcribing'
              ? '正在转文字…'
              : '正在准备录音…'
        }}
      </text>
      <button role="button" class="text-button" @click="emit('voice-cancel')">取消</button>
    </view>
    <view class="assistant-composer-row">
      <button
        role="button"
        class="input-icon"
        :disabled="disabled"
        :aria-label="voiceMode ? '切换文字' : '切换语音'"
        @click="emit('voice-toggle')"
      >
        <wd-icon :name="voiceMode ? 'edit' : 'sound'" size="25px" />
      </button>
      <button
        role="button"
        v-if="voiceMode"
        class="voice-button"
        :class="{
          'voice-holding': phase === 'recording',
          'voice-cancelling': voiceCancelPending,
        }"
        :disabled="locked || choosing || phase === 'stopping' || phase === 'transcribing'"
        aria-label="点击开始原生语音识别"
        @click="emit('voice-start', { touches: [{ identifier: 0, clientY: 0 }] })"
      >
        {{
          phase === 'recording'
            ? '正在听取语音…'
            : phase === 'starting'
              ? '正在准备…'
              : phase === 'transcribing'
                ? '正在转文字…'
                : '点击说话（原生语音）'
        }}
      </button>
      <textarea
        v-else
        v-model="input"
        class="message-input"
        aria-label="输入消息"
        placeholder="试试：明天有哪些作业？"
        placeholder-style="font-size: 15px; line-height: 22px;"
        :maxlength="-1"
        :focus="focused"
        :disabled="locked"
        auto-height
        :adjust-position="false"
        :cursor-spacing="12"
        :show-confirm-bar="false"
        @focus="focused = true"
        @blur="focused = false"
        @keyboardheightchange="keyboardChange"
      />
      <button
        role="button"
        class="input-icon image-button"
        :disabled="disabled"
        aria-label="选择图片"
        @click="emit('choose-image')"
      >
        <wd-icon name="image" size="25px" />
      </button>
      <button
        role="button"
        class="send-button"
        :disabled="disabled || !input.trim() || voiceMode"
        aria-label="发送消息"
        @click="emit('send')"
      >
        <wd-icon name="arrow-up" size="23px" />
      </button>
    </view>
  </view>
</template>

<style scoped>
.assistant-composer {
  position: relative;
  z-index: 1;
  flex-shrink: 0;
  padding: 8px 10px calc(10px + env(safe-area-inset-bottom));
  background: transparent;
}
.assistant-composer.keyboard-open {
  padding-bottom: 8px;
}
.assistant-composer-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 56px;
  border-radius: 30px;
  background: #f9fcff;
  border: 1px solid #fff;
  box-shadow: 0 3px 12px #367dcc15;
  padding: 6px 8px;
  box-sizing: border-box;
}
.input-icon {
  margin: 0;
  padding: 0;
  width: 34px;
  height: 38px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 0;
  color: #162c54;
  flex-shrink: 0;
}
.input-icon::after,
.send-button::after {
  border: 0;
}
.message-input {
  box-sizing: border-box;
  flex: 1;
  min-width: 0;
  border: 1px solid #cde0ff;
  border-radius: 20px;
  min-height: 38px;
  max-height: 110px;
  padding: 7px 11px;
  font-size: 15px;
  line-height: 22px;
  background: #f7fbff;
  width: 100%;
}
.send-button {
  margin: 0;
  width: 37px;
  height: 37px;
  flex-shrink: 0;
  border-radius: 50%;
  background: #1680ff;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
}
.send-button[disabled] {
  background: #b2d2f9;
  color: #fff;
}
.voice-button {
  flex: 1;
  min-width: 0;
  height: 38px;
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  border: 1px solid #cde0ff;
  background: #eef6ff;
  color: #315984;
  border-radius: 20px;
  padding: 0 11px;
  line-height: 20px;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: none;
}
.voice-button.voice-holding {
  background: #d8eaff;
  border-color: #87baff;
}
.voice-button.voice-cancelling {
  background: #fff0ed;
  border-color: #efb4a6;
  color: #ad513c;
}
.voice-button::after {
  border: 0;
}
.recording-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 12px;
  font-size: 13px;
  color: #327bce;
}

.text-button {
  margin: 0;
  padding: 4px 0;
  color: #2677d6;
  font-size: 12px;
  background: transparent;
  border: 0;
  line-height: 1.5;
  flex-shrink: 0;
}
.text-button::after { border: 0; }

@media (max-width: 350px) {
  .assistant-composer {
    padding-left: 7px;
    padding-right: 7px;
  }
  .assistant-composer-row {
    gap: 3px;
  }
  .input-icon {
    width: 29px;
  }
  .message-input {
    font-size: 12px;
    padding-left: 8px;
  }
}
</style>
