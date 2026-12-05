<script setup lang="ts">
/** @description 核对相似作业及其字段差异。 */
import { ref, watch } from 'vue';
import type { AssignmentMatch, MatchField } from '../api/types';
import { fieldLabels, formatChange } from '../utils/assignmentMatch';

const props = defineProps<{ match: AssignmentMatch; busy: boolean; member: boolean }>();
const emit = defineEmits<{
  create: [];
  update: [fields: MatchField[]];
  view: [id: string];
  cancel: [];
}>();
const checked = ref<MatchField[]>([]);
watch(
  () => props.match,
  () => {
    checked.value = [];
  },
);
const labels = {
  NEW: '本次检查可继续创建',
  DUPLICATE: '发现重复作业',
  CHANGE: '发现可能的作业变更',
  SIMILAR: '找到相似作业，请核对是否属于不同任务',
  UNCERTAIN: '请核对疑似相似作业',
};
function toggle(field: MatchField) {
  if (checked.value.includes(field))
    checked.value = checked.value.filter((value) => value !== field);
  else checked.value = [...checked.value, field];
}
</script>

<template>
  <view class="match-review">
    <text class="h2">{{ labels[match.kind] }}</text>
    <text v-if="match.degraded" class="caption">本次检查未完成全部步骤，请继续人工核对。</text>
    <text v-if="match.candidate" class="caption">
      {{ match.candidate.title }} ·
      {{ match.candidate.visibility === 'COURSE' ? '共享作业' : '个人作业' }}
    </text>
    <text v-if="match.evidence" class="caption">通知依据 · {{ match.evidence }}</text>
    <template v-if="match.kind === 'CHANGE'">
      <text class="caption">请勾选通知中明确变更且你已核对的字段。</text>
      <view
        v-for="row in match.differences"
        :key="row.field"
        class="difference"
        @click="toggle(row.field)"
      >
        <view>
          <checkbox :checked="checked.includes(row.field)" />
          <text>{{ fieldLabels[row.field] }}</text>
        </view>
        <text class="caption">原值 · {{ formatChange(row.field, row.before) }}</text>
        <text class="caption">建议值 · {{ formatChange(row.field, row.after) }}</text>
      </view>
      <button
        class="btn primary"
        :disabled="busy || !checked.length"
        @click="emit('update', checked)"
      >
        {{ member && match.candidate?.visibility === 'COURSE' ? '提交变更投稿' : '确认更新原作业' }}
      </button>
    </template>
    <button
      v-if="match.candidate"
      class="btn secondary"
      :disabled="busy"
      @click="emit('view', match.candidate.id)"
    >
      查看已有作业
    </button>
    <view class="button-pair">
      <button class="btn secondary" :disabled="busy" @click="emit('create')">仍然创建</button>
      <button class="btn secondary" :disabled="busy" @click="emit('cancel')">返回核对</button>
    </view>
  </view>
</template>

<style scoped>
.match-review {
  display: grid;
  gap: 12rpx;
  padding: 20rpx;
  background: #f1f6ff;
  border: 1px solid #dbe8fd;
  border-radius: 18rpx;
}
.difference {
  display: grid;
  gap: 6rpx;
  background: white;
  border-radius: 12rpx;
  padding: 12rpx;
  overflow-wrap: anywhere;
}
.caption {
  display: block;
}
</style>
