/** @description 本地 SQLite 管理用户自填 OpenAI 兼容大模型 API Key 配置与连通性测试。 */
import { ApiError } from '../api/error';
import { dbQueryOne, dbRun } from '../db/sqlite';
import { ensureDefaultUserSettings } from '../db/seed';
import { isNetworkOnline } from '../native/device';
import { nativeHttpPostJson } from '../native/yunxiaolingPlugin';

export interface AiProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  chatModel: string;
  visionModel: string;
  hint: string;
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    chatModel: 'deepseek-chat',
    visionModel: '',
    hint: '适合文字识别、对话记作业与待办问答（DeepSeek 当前无视觉模型，图片识别请改用通义千问 DashScope 或 OpenAI）。',
  },
  {
    id: 'dashscope',
    label: '通义千问 (DashScope)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    chatModel: 'qwen-plus',
    visionModel: 'qwen-vl-plus',
    hint: '阿里云百炼 OpenAI 兼容接口，同时支持文本对话与图片/课表视觉识别。',
  },
  {
    id: 'siliconflow',
    label: '硅基流动 (SiliconFlow)',
    baseUrl: 'https://api.siliconflow.cn/v1',
    chatModel: 'Qwen/Qwen2.5-7B-Instruct',
    visionModel: 'Qwen/Qwen2.5-VL-72B-Instruct',
    hint: '支持多种开源文本与视觉模型。',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    chatModel: 'gpt-4o-mini',
    visionModel: 'gpt-4o-mini',
    hint: 'GPT-4o-mini 原生支持文本与图像理解。',
  },
  {
    id: 'custom',
    label: '自定义兼容接口',
    baseUrl: '',
    chatModel: '',
    visionModel: '',
    hint: '填写任意 OpenAI /chat/completions 兼容网关地址与模型名称。',
  },
];

export interface AiSettings {
  provider: string;
  baseUrl: string;
  apiKey: string;
  chatModel: string;
  visionModel: string;
  configured: boolean;
}

interface AiSettingsRow {
  provider: string;
  base_url: string;
  api_key: string;
  chat_model: string;
  vision_model: string;
}

const OBF_PREFIX = 'obf:v1:';

/** 对保存在本地 SQLite 的 API Key 做轻量本地混淆，避免纯明文落库（卸载或注销账号即清除）。 */
function obfuscateApiKey(userId: string, plain: string): string {
  if (!plain) return '';
  const salt = `yxl#${userId}#cordova`;
  const bytes = new TextEncoder().encode(plain);
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[i] = bytes[i] ^ salt.charCodeAt(i % salt.length);
  }
  let bin = '';
  for (let i = 0; i < out.length; i++) bin += String.fromCharCode(out[i]);
  return OBF_PREFIX + btoa(bin);
}

function deobfuscateApiKey(userId: string, stored: string): string {
  if (!stored) return '';
  if (!stored.startsWith(OBF_PREFIX)) return stored;
  try {
    const bin = atob(stored.slice(OBF_PREFIX.length));
    const salt = `yxl#${userId}#cordova`;
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i) ^ salt.charCodeAt(i % salt.length);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

export async function getAiSettings(userId: string): Promise<AiSettings> {
  await ensureDefaultUserSettings(userId);
  const row = await dbQueryOne<AiSettingsRow>('SELECT * FROM ai_settings WHERE user_id = ?', [userId]);
  const apiKey = deobfuscateApiKey(userId, (row?.api_key || '').trim()).trim();
  const baseUrl = (row?.base_url || 'https://api.deepseek.com/v1').trim();
  const chatModel = (row?.chat_model || 'deepseek-chat').trim();
  const visionModel = (row?.vision_model || '').trim();

  return {
    provider: row?.provider || 'deepseek',
    baseUrl,
    apiKey,
    chatModel,
    visionModel,
    configured: Boolean(apiKey && baseUrl && chatModel),
  };
}

export async function saveAiSettings(
  userId: string,
  input: Partial<AiSettings>,
): Promise<AiSettings> {
  const current = await getAiSettings(userId);
  const provider = (input.provider ?? current.provider).trim() || 'custom';
  const baseUrl = (input.baseUrl ?? current.baseUrl).trim().replace(/\/+$/, '');
  const apiKey = (input.apiKey ?? current.apiKey).trim();
  const chatModel = (input.chatModel ?? current.chatModel).trim();
  const visionModel = (input.visionModel ?? current.visionModel).trim();

  if (!baseUrl) throw new ApiError('INVALID_INPUT', '请填写接口地址（Base URL）');
  if (!/^https:\/\//i.test(baseUrl)) {
    throw new ApiError('INVALID_INPUT', 'Android 端已关闭明文流量，请填写 https:// 开头的接口地址');
  }
  if (!chatModel) throw new ApiError('INVALID_INPUT', '请填写文本对话模型名称');

  const now = new Date().toISOString();
  await dbRun(
    `INSERT OR REPLACE INTO ai_settings
     (user_id, provider, base_url, api_key, chat_model, vision_model, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [userId, provider, baseUrl, obfuscateApiKey(userId, apiKey), chatModel, visionModel, now],
  );
  return getAiSettings(userId);
}

/** 发送最小连通性测试请求，验证用户填写的 API Key 与 Base URL 是否可用。 */
export async function testAiSettingsConnection(
  input: Pick<AiSettings, 'baseUrl' | 'apiKey' | 'chatModel'>,
): Promise<{ ok: boolean; reply: string; latencyMs: number }> {
  const baseUrl = (input.baseUrl || '').trim().replace(/\/+$/, '');
  const apiKey = (input.apiKey || '').trim();
  const model = (input.chatModel || '').trim();

  if (!apiKey) throw new ApiError('AI_NOT_CONFIGURED', '请先填写 API Key');
  if (!baseUrl) throw new ApiError('INVALID_INPUT', '请先填写 Base URL');
  if (!/^https:\/\//i.test(baseUrl)) {
    throw new ApiError('INVALID_INPUT', 'Android 端已关闭明文流量，请填写 https:// 开头的接口地址');
  }
  if (!model) throw new ApiError('INVALID_INPUT', '请先填写对话模型名称');
  if (!isNetworkOnline()) throw new ApiError('NETWORK_ERROR', '当前设备处于离线状态，无法测试大模型连接');

  const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  const started = Date.now();
  const res = await nativeHttpPostJson({
    url: endpoint,
    headers: { Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: '请只回复 OK' }],
      max_tokens: 16,
      temperature: 0,
    }),
    timeoutMs: 30000,
  });

  if (res.status < 200 || res.status >= 300) {
    let detail = `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(res.body);
      detail = parsed?.error?.message || parsed?.message || detail;
    } catch {
      // 保留状态码
    }
    throw new ApiError('AI_CONNECTION_FAILED', `接口连接失败：${detail}`);
  }

  let reply = 'OK';
  try {
    const parsed = JSON.parse(res.body);
    reply = String(parsed?.choices?.[0]?.message?.content || 'OK').trim();
  } catch {
    reply = 'OK';
  }
  return { ok: true, reply, latencyMs: Date.now() - started };
}
