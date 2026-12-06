<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { get, post, put } from '../api/client';
import { useAction, usePage } from '../composables/usePage';
import PageFrame from '../components/PageFrame.vue';
import LoadState from '../components/LoadState.vue';
import UiNote from '../components/UiNote.vue';
import { AI_PROVIDER_PRESETS, type AiSettings } from '../services/aiSettingsService';

const form = reactive<AiSettings>({
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  chatModel: 'deepseek-chat',
  visionModel: '',
  configured: false,
});

const ready = ref(false);
const showKey = ref(false);
const testResult = ref('');
const testError = ref('');
const { busy, act } = useAction();

const currentPreset = computed(
  () => AI_PROVIDER_PRESETS.find((p) => p.id === form.provider) || AI_PROVIDER_PRESETS[0],
);

const { loading, error, refresh } = usePage(
  async () => {
    const saved = await get<AiSettings>('/settings/ai');
    Object.assign(form, saved);
    ready.value = true;
  },
  true,
  { autoRefresh: false, refreshOnShow: false },
);

function selectProvider(id: string) {
  const preset = AI_PROVIDER_PRESETS.find((p) => p.id === id);
  if (!preset) return;
  form.provider = preset.id;
  if (preset.baseUrl) form.baseUrl = preset.baseUrl;
  if (preset.chatModel) form.chatModel = preset.chatModel;
  form.visionModel = preset.visionModel;
  testResult.value = '';
  testError.value = '';
}

async function save() {
  testError.value = '';
  await act(async () => {
    const saved = await put<AiSettings>('/settings/ai', {
      provider: form.provider,
      baseUrl: form.baseUrl,
      apiKey: form.apiKey,
      chatModel: form.chatModel,
      visionModel: form.visionModel,
    });
    Object.assign(form, saved);
    uni.showToast({
      title: saved.configured ? 'AI 配置已保存到 SQLite' : '配置已保存（未填 Key）',
      icon: 'success',
    });
  });
}

async function testConnection() {
  testResult.value = '';
  testError.value = '';
  await act(async () => {
    try {
      const res = await post<{ ok: boolean; reply: string; latencyMs: number }>('/settings/ai/test', {
        baseUrl: form.baseUrl,
        apiKey: form.apiKey,
        chatModel: form.chatModel,
      });
      testResult.value = `连接成功！模型响应「${res.reply}」（耗时 ${res.latencyMs}ms）`;
    } catch (e) {
      testError.value = e instanceof Error ? e.message : '连接测试失败';
    }
  });
}
</script>
<template>
  <PageFrame account-only title="AI 模型设置">
    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <template v-if="ready">
      <UiNote>
        云小铃 Cordova 版不经过任何中间服务器，直接从设备通过 OpenAI 兼容协议请求你配置的模型接口，API Key 仅保存在本机 SQLite 数据库中。
      </UiNote>

      <view class="section"><text class="h2">选择服务商预设</text></view>
      <view class="card">
        <view class="preset-grid">
          <view
            v-for="p in AI_PROVIDER_PRESETS"
            :key="p.id"
            class="preset-chip"
            :class="{ active: form.provider === p.id }"
            @click="selectProvider(p.id)"
          >
            {{ p.label }}
          </view>
        </view>
        <view class="caption" style="margin-top: 8px">{{ currentPreset.hint }}</view>
      </view>

      <view class="section"><text class="h2">接口参数</text></view>
      <view :key="form.provider" class="card form-card">
        <view class="field">
          <text class="label">API Base URL</text>
          <input
            v-model="form.baseUrl"
            class="input"
            placeholder="例如 https://api.deepseek.com/v1"
          />
          <view v-if="form.baseUrl.trim().toLowerCase().startsWith('http://')" class="caption" style="color: #c25e00; margin-top: 4px">
            安全提示：Android 端已关闭明文 HTTP 流量，请使用 https:// 接口地址。
          </view>
        </view>

        <view class="field">
          <view class="spread">
            <text class="label">API Key</text>
            <text class="link" @click="showKey = !showKey">{{ showKey ? '隐藏' : '显示' }}</text>
          </view>
          <input
            v-model="form.apiKey"
            class="input"
            :password="!showKey"
            placeholder="请输入你的 API Key（如 sk-...）"
          />
        </view>

        <view class="field">
          <text class="label">文本对话模型（记作业 / 查待办）</text>
          <input
            v-model="form.chatModel"
            class="input"
            placeholder="例如 deepseek-chat / qwen-plus / gpt-4o-mini"
          />
        </view>

        <view class="field">
          <text class="label">视觉识别模型（作业截图 / 课表导入）</text>
          <input
            v-model="form.visionModel"
            class="input"
            placeholder="例如 qwen-vl-plus / gpt-4o-mini（不支持可留空）"
          />
          <view class="caption" style="margin-top: 4px">留空表示当前服务商不支持图片识别。</view>
        </view>
      </view>

      <view v-if="testResult" class="note green">{{ testResult }}</view>
      <view v-if="testError" class="note orange">{{ testError }}</view>

      <button class="btn primary" :loading="busy" @click="save">保存配置到本机 SQLite</button>
      <button class="btn secondary" :loading="busy" @click="testConnection">测试模型连通性</button>
    </template>
  </PageFrame>
</template>
<style scoped>
.preset-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.preset-chip {
  padding: 7px 12px;
  border-radius: 999px;
  background: #f1f6fc;
  color: #4f637f;
  font-size: 13px;
  font-weight: 600;
  border: 1px solid transparent;
}
.preset-chip.active {
  background: #e6f0ff;
  color: #1669ef;
  border-color: #9dc2ff;
}
.form-card {
  padding: 16px;
}
.field {
  margin-bottom: 14px;
}
.field:last-child {
  margin-bottom: 0;
}
.label {
  display: block;
  font-size: 13px;
  color: #4f637f;
  margin-bottom: 6px;
  font-weight: 600;
}
.input {
  width: 100%;
  box-sizing: border-box;
  min-height: 44px;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid #d7e4f4;
  background: #f7fbff;
  font-size: 14px;
  color: #17284c;
}
</style>
