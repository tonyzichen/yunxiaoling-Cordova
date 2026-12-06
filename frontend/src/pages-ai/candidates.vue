<script setup lang="ts">
import { post } from '../api/client';
import type { AiResult } from '../api/types';
import { useDraft } from './stores/draft';
import { useAction, go, stamp } from '../composables/usePage';
import PageFrame from '../components/PageFrame.vue';
import UiNote from '../components/UiNote.vue';
const store = useDraft();
const { busy, act } = useAction();
async function select(index: number) {
  await act(async () => {
    store.result = await post<AiResult>(
      '/ai/candidates/' + encodeURIComponent(store.candidateSessionId) + '/select',
      { index },
    );
    go('/pages-ai/review');
  });
}
</script>
<template>
  <PageFrame account-only title="选择作业草稿">
    <UiNote icon="chat">
      识别到多份作业。请先选择一份核对，其他候选在当前20分钟会话中保留，不会自动保存。
    </UiNote>
    <view v-for="(candidate, i) in store.candidates" :key="i" class="card">
      <view class="h2">{{ candidate.draft.title || '待核对作业' }}</view>
      <view class="muted">{{ candidate.draft.description }}</view>
      <view v-if="candidate.courseNameHint" class="caption">
        识别到的课程：{{ candidate.courseNameHint }}
      </view>
      <view class="row">
        <text class="row-label">截止时间</text>
        <text class="row-value">{{ stamp(candidate.draft.dueAt) }}</text>
      </view>
      <button class="btn primary" :loading="busy" @click="select(i)">核对这份作业</button>
    </view>
    <view v-if="!store.candidates.length" class="card empty">
      当前没有有效候选
      <button class="btn secondary" @click="go('/pages-ai/input')">重新识别</button>
    </view>
  </PageFrame>
</template>
