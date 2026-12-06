<script setup lang="ts">
import { go, stamp } from '../../composables/usePage';
import { formatMessageTimes } from '../../utils/time';
import type { AssistantMessage } from '../stores/assistant';
import type { AssistantReceipt, QueryResult } from '../../api/types';

defineProps<{ item: AssistantMessage; reminder?: boolean }>();
const emit = defineEmits<{
  'image-load': [];
  'select-course': [candidate: NonNullable<QueryResult['courseCandidates']>[number]];
  'open-receipt': [receipt: AssistantReceipt];
}>();
function preview(path?: string) {
  if (path) uni.previewImage({ urls: [path] });
}
</script>
<template>
  <view
    class="message-row"
    :class="item.role"
  >
    <view v-if="item.role === 'assistant'" class="cloud-avatar">
      <view class="cloud-face"><text>•‿•</text></view>
    </view>
    <view class="bubble">
      <text class="message-text">{{ item.role === 'assistant' ? formatMessageTimes(item.text) : item.text }}</text>
      <image
        v-if="item.image"
        class="message-image"
        :src="item.image"
        mode="aspectFit"
        @load="emit('image-load')"
        @click="preview(item.image)"
      />
      <view v-if="item.query" class="query-result">
        <text class="small">查询基准：{{ stamp(item.query.asOf) }}</text>
        <text v-if="item.query.explanation" class="message-text">
          {{ formatMessageTimes(item.query.explanation) }}
        </text>
        <text v-if="item.query.truncated" class="small">结果较多，请缩小查询范围。</text>
        <button
          role="button"
          v-for="candidate in item.query.courseCandidates"
          :key="candidate.id"
          class="result-link"
          @click="emit('select-course', candidate)"
        >
          {{ candidate.name }} · {{ candidate.teacherName || '教师未填' }}
        </button>
        <button
          role="button"
          v-for="task in item.query.references"
          :key="task.assignmentId"
          class="result-link"
          @click="go('/pages/assignment/detail?id=' + task.assignmentId)"
        >
          <text>{{ task.title }} · {{ task.courseName }}</text>
          <text class="small">
            {{ stamp(task.dueAt) }} ·
            {{ task.completionStatus === 'COMPLETED' ? '本人已完成' : '本人未完成' }}
          </text>
          <text v-if="task.answer">{{ formatMessageTimes(task.answer) }}</text>
          <text v-for="(evidence, i) in task.sourceEvidence" :key="i" class="small">
            来源：“{{ evidence.quote }}”
          </text>
        </button>
      </view>
      <template v-if="item.receipt">
        <view v-for="(skip, i) in item.receipt.result.skipped || []" :key="i" class="small">
          {{ skip.name }}：{{ skip.reason }}
        </view>
        <button
          role="button"
          v-for="created in item.receipt.result.created || []"
          :key="created.id"
          class="result-link"
          @click="go('/pages/course/detail?id=' + created.id)"
        >
          {{ created.name }} ›
        </button>
        <button role="button" class="pill primary" @click="item.receipt && emit('open-receipt', item.receipt)">
          {{
            item.receipt.intent === 'CREATE_ASSIGNMENT'
              ? '查看作业'
              : '查看课程'
          }}
        </button>
      </template>
    </view>
    <view v-if="item.role === 'user'" class="user-avatar">
      <wd-icon name="user" size="22px" />
    </view>
  </view>
</template>
<style scoped>
.message-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0 0 16px;
}
.message-row.user {
  justify-content: flex-end;
}
.cloud-avatar {
  width: 31px;
  height: 31px;
  border-radius: 50%;
  flex-shrink: 0;
  background: #b9dfff;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 3px;
  box-shadow: inset 0 0 7px #65abec55;
}
.cloud-face {
  position: relative;
  width: 24px;
  height: 17px;
  border-radius: 50%;
  background: #f7fcff;
  color: #2788f7;
  text-align: center;
  line-height: 13px;
  font-size: 21px;
  font-weight: 800;
  box-shadow: 0 3px 4px #2788f744;
}
.cloud-face text {
  position: relative;
  z-index: 1;
  font-size: 11px;
  line-height: 15px;
  display: block;
}
.cloud-face:before,
.cloud-face:after {
  content: '';
  position: absolute;
  width: 12px;
  height: 13px;
  background: #f7fcff;
  border-radius: 50%;
  top: -5px;
}
.cloud-face:before {
  left: 2px;
}
.cloud-face:after {
  right: 2px;
}
.user-avatar {
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #c8e4ff;
  border-radius: 50%;
  color: #1682ff;
  flex-shrink: 0;
}
.bubble {
  background: #fff;
  border: 1px solid #d5e7fd;
  border-radius: 17px;
  padding: 12px 13px;
  max-width: calc(100% - 39px);
  box-sizing: border-box;
  font-size: 15px;
  line-height: 1.65;
  overflow-wrap: anywhere;
  box-shadow: 0 2px 5px #3b81b408;
}
.user .bubble {
  background: #c9e4ff;
  border-color: transparent;
  max-width: calc(100% - 45px);
}
.message-text {
  display: block;
  white-space: pre-wrap;
}
.message-image {
  display: block;
  max-width: 100%;
  width: 210px;
  height: 150px;
  margin-top: 8px;
}
.small {
  font-size: 12px;
  line-height: 1.6;
  color: #6e809e;
  display: block;
}
.pill {
  font-size: 13px;
  line-height: 1.5;
  padding: 9px 13px;
  margin: 6px 0 0;
  background: #f3f8ff;
  border: 1px solid #bad8ff;
  border-radius: 22px;
  color: #1671e9;
  min-height: 37px;
  box-sizing: border-box;
}
.pill::after {
  border: 0;
}
.pill.primary {
  color: #fff;
  background: #1680ff;
  border-color: #1680ff;
}
.result-link {
  margin: 9px 0 0;
  width: 100%;
  padding: 9px 10px;
  text-align: left;
  background: #f2f8ff;
  border: 1px solid #e1edfd;
  border-radius: 9px;
  color: #2469bd;
  font-size: 13px;
  line-height: 1.6;
  white-space: normal;
}
.result-link text {
  display: block;
}
.result-link::after {
  border: 0;
}
.query-result {
  margin-top: 8px;
}
@media (max-width: 350px) {
  .bubble { font-size: 14px; }
}
</style>
