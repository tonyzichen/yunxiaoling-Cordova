<script setup lang="ts">
const ui = uni;
import { computed, ref } from 'vue';
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app';
import { uploadImage, ApiError } from '../api/client';
import { extractAssignment } from '../api/assistant';
import { useDraft } from './stores/draft';
import { go, requireLogin } from '../composables/usePage';
import PageFrame from '../components/PageFrame.vue';
import RobotBanner from '../components/RobotBanner.vue';
import UiNote from '../components/UiNote.vue';
import { dateKey } from '../utils/time';
import { exceedsTextInputLimit, textInputLimitMessage } from './utils/textInput';
import { pickImageAsDataUrl } from '../native/camera';
const mode = ref('TEXT'),
  source = ref(''),
  reference = ref(dateKey(Date.now())),
  path = ref(''),
  busy = ref(false),
  choosing = ref(false),
  error = ref(''),
  trace = ref('');
const draft = useDraft();
const sourceTooLong = computed(() => exceedsTextInputLimit(source.value.trim()));
let active = true,
  disposed = false;
let recognition = 0;
onShow(() => {
  active = true;
});
function leave() {
  active = false;
  recognition++;
  busy.value = false;
}
onHide(leave);
onUnload(() => {
  leave();
  disposed = true;
});
onLoad((q) => (mode.value = q?.mode === 'IMAGE' ? 'IMAGE' : 'TEXT'));
async function choose() {
  if (busy.value || choosing.value) return;
  choosing.value = true;
  try {
    const selected = await pickImageAsDataUrl('ask');
    if (disposed) return;
    path.value = selected;
    error.value = '';
  } catch (e) {
    if (!active || disposed) return;
    uni.showToast({
      title: e instanceof Error ? e.message : '未选择截图，可稍后重试',
      icon: 'none',
    });
  } finally {
    choosing.value = false;
  }
}
async function recognize() {
  if (busy.value || choosing.value || !active) return;
  if (mode.value === 'TEXT' && sourceTooLong.value) {
    uni.showToast({ title: textInputLimitMessage, icon: 'none' });
    return;
  }
  if ((mode.value === 'TEXT' && !source.value.trim()) || (mode.value === 'IMAGE' && !path.value)) {
    uni.showToast({
      title: mode.value === 'IMAGE' ? '请先选择截图' : '请先粘贴通知',
      icon: 'none',
    });
    return;
  }
  if (!requireLogin()) return;
  const ticket = ++recognition;
  const inputMode = mode.value;
  const inputPath = path.value;
  const inputText = source.value.trim();
  const referenceDate = reference.value;
  busy.value = true;
  error.value = '';
  trace.value = '';
  try {
    let imageId: string | undefined;
    if (inputMode === 'IMAGE') imageId = (await uploadImage(inputPath)).imageId;
    if (ticket !== recognition) return;
    const r = await extractAssignment({
      mode: inputMode,
      sourceText: inputMode === 'TEXT' ? inputText : undefined,
      imageId,
      referenceDate,
      consent: true,
    });
    if (ticket !== recognition) return;
    draft.sourceImagePath = inputMode === 'IMAGE' ? inputPath : '';
    if (r.candidates?.length) {
      draft.candidates = r.candidates;
      draft.candidateSessionId = r.candidateSessionId || '';
      go('/pages-ai/candidates');
    } else {
      draft.result = r;
      go('/pages-ai/review');
    }
  } catch (e) {
    if (ticket !== recognition) return;
    error.value = e instanceof Error ? e.message : '识别未完成，请重试';
    trace.value = e instanceof ApiError ? e.traceId || '' : '';
  } finally {
    if (ticket === recognition) busy.value = false;
  }
}
</script>
<template>
  <PageFrame
    :demo-description="mode === 'IMAGE' ? '可以选图预览，识别需登录' : '可以输入文字，识别需登录'"
    :title="error ? '识别失败与重试' : mode === 'IMAGE' ? '截图识别' : '粘贴通知'"
  >
    <!-- 识别失败与恢复入口 -->
    <template v-if="error">
      <view class="state">
        <view class="state-icon orange"><wd-icon name="warning" size="32px" /></view>
        <view class="h1">这次没能完成识别</view>
        <view class="muted">{{ error }}</view>
      </view>
      <view class="card">
        <view class="h2">本次识别</view>
        <view class="row">
          <text class="row-label">来源</text>
          <text class="row-value">{{ mode === 'IMAGE' ? '你主动选择的截图' : '粘贴通知' }}</text>
        </view>
        <view class="row">
          <text class="row-label">正式作业</text>
          <text class="row-value">未生成作业</text>
        </view>
        <view class="row">
          <text class="row-label">参考编号</text>
          <text class="row-value">{{ trace || '暂未生成' }}</text>
        </view>
        <view class="muted">请保留已有信息，检查网络后重试。</view>
      </view>
      <UiNote tone="orange" icon="warning">
        没有新增或发布作业。可稍后重试，或改用文字识别和手动录入。
      </UiNote>
      <button class="btn primary" :loading="busy" @click="recognize">重试识别</button>
      <button v-if="mode === 'IMAGE'" class="btn secondary" @click="choose">更换图片</button>
      <button
        class="btn secondary"
        @click="
          mode = 'TEXT';
          error = '';
        "
      >
        粘贴通知文字
      </button>
      <button class="btn secondary" @click="go('/pages-assignment/editor')">手动新增作业</button>
    </template>
    <template v-else>
      <!-- 文字或图片输入 -->
      <RobotBanner
        :title="mode === 'IMAGE' ? '选一张作业通知' : '通知一贴，作业记好'"
        :description="
          mode === 'IMAGE' ? '选择清晰、完整的作业通知截图。' : '粘贴老师布置的作业通知。'
        "
      />
      <view v-if="mode === 'TEXT'" class="card form-card">
        <view class="field">
          <view class="field-label">
            通知原文
            <text class="required">*</text>
          </view>
          <view class="input textarea notice-source">
            <textarea
              v-model="source"
              placeholder="粘贴作业通知，提取作业名称、截止时间和提交方式"
              :maxlength="-1"
              :auto-height="false"
              style="height: 140px"
            />
          </view>
          <view v-if="sourceTooLong" class="hint" role="alert">{{ textInputLimitMessage }}</view>
        </view>
      </view>
      <view v-else class="card">
        <view class="upload">
          <image
            v-if="path"
            :src="path"
            mode="aspectFit"
            style="width: 100%; height: 200px"
            @click="ui.previewImage({ urls: [path] })"
          />
          <wd-icon v-else name="image" size="43px" color="#8fbcff" />
          <template v-if="!path">
            <view class="h2">尚未选择截图</view>
            <view class="muted">选择清晰、完整的作业通知</view>
          </template>
          <button class="btn secondary" @click="choose">
            <wd-icon name="add" size="18px" />
            {{ path ? '更换截图' : '从相册选择截图' }}
          </button>
        </view>
      </view>
      <view class="card">
        <view class="field">
          <view class="field-label">通知日期</view>
          <picker mode="date" :value="reference" @change="reference = $event.detail.value">
            <view class="input">
              <text>{{ reference }}</text>
              <wd-icon name="arrow-right" size="14px" color="#a4b5cb" />
            </view>
          </picker>
          <view class="hint">
            默认今天；旧截图或旧通知请选择原通知日期，用于理解“今天”“本周日”等时间。图中明确的年月日优先。
          </view>
        </view>
      </view>
      <button
        class="btn primary"
        :loading="busy"
        :disabled="mode === 'TEXT' && sourceTooLong"
        @click="recognize"
      >
        {{ busy ? '正在识别，请稍候…' : '识别并生成作业草稿' }}
      </button>
      <button
        class="btn secondary"
        @click="mode === 'IMAGE' ? go('/pages-ai/input') : go('/pages-assignment/editor')"
      >
        {{ mode === 'IMAGE' ? '改用粘贴通知' : '改为手动新增' }}
      </button>
      <view v-if="mode === 'IMAGE'" class="card image-guide">
        <view class="entry">
          <view class="entry-icon blue"><wd-icon name="scan" /></view>
          <view class="entry-copy">
            <view class="entry-title">选择后可预览</view>
            <view class="caption">确认图片正确，再进行识别</view>
          </view>
        </view>
        <view class="entry">
          <view class="entry-icon blue"><wd-icon name="chat" /></view>
          <view class="entry-copy">
            <view class="entry-title">识别后核对</view>
            <view class="caption">不确定的字段会提示你补充</view>
          </view>
        </view>
      </view>
      <view class="action-caption">生成的草稿仍需人工核对，不会直接发布或保存。</view>
    </template>
  </PageFrame>
</template>
<style scoped>
.image-guide {
  margin-top: 14px;
}
.input.notice-source {
  display: block;
  min-height: 0;
}
.notice-source textarea {
  display: block;
  flex: none;
  height: 140px;
  min-height: 140px;
  max-height: 140px;
}
</style>
