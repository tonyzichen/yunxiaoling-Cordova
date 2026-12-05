<script setup lang="ts">
import { ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { get, post, idempotencyKey } from '../api/client';
import type { Task } from '../api/types';
import { methodLabels } from '../api/types';
import { usePage, useAction, returnToAssignment, stamp } from '../composables/usePage';
import PageFrame from '../components/PageFrame.vue';
import CourseHero from '../components/CourseHero.vue';
import UiNote from '../components/UiNote.vue';
import LoadState from '../components/LoadState.vue';
const id = ref(''),
  task = ref<Task>(),
  success = ref(false),
  key = idempotencyKey();
onLoad((q) => (id.value = q?.id || ''));
const { busy, act } = useAction();
const { loading, error, refresh } = usePage(async () => {
  task.value = await get<Task>('/assignments/' + id.value);
});
async function complete() {
  await act(async () => {
    task.value = await post<Task>('/assignments/' + id.value + '/complete', {}, key);
    success.value = true;
  });
}
async function reopen() {
  await act(async () => {
    await post('/assignments/' + id.value + '/reopen', {}, idempotencyKey());
    returnToAssignment(id.value);
  });
}
</script>
<template>
  <PageFrame account-only :title="success ? '完成成功' : '完成确认'">
    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <!-- 作业信息及个人完成确认 -->
    <template v-if="task && !error">
      <view class="state">
        <view class="state-icon" :class="success ? 'green' : 'blue'">
          <wd-icon name="check" size="34px" />
        </view>
        <view class="h1">{{ success ? '完成成功' : '确认这项作业已办妥？' }}</view>
        <view class="muted">
          {{ success ? '这项作业已标记为完成。' : '请在自行完成作业要求后标记。' }}
        </view>
      </view>
      <view class="card">
        <CourseHero
          :color="task.courseColor"
          :name="task.courseName"
          :teacher="task.teacherName"
        />
        <view class="h2">{{ task.title }}</view>
        <view class="row">
          <text class="row-label">我的状态</text>
          <text class="tag" :class="success ? 'green' : 'blue'">
            {{ success ? '已完成' : '未完成' }}
          </text>
        </view>
        <view v-if="success" class="row">
          <text class="row-label">完成时间</text>
          <text class="row-value">{{ stamp(task.completedAt) }}</text>
        </view>
        <view class="row">
          <text class="row-label">截止时间</text>
          <text class="row-value">{{ stamp(task.dueAt) }}</text>
        </view>
        <view v-if="!success" class="row">
          <text class="row-label">提交方式</text>
          <text class="row-value">
            {{ task.submissionMethod ? methodLabels[task.submissionMethod] : '' }}
          </text>
        </view>
        <view v-if="!success" class="read-copy" style="margin-top: 15px">
          {{ task.description }}
        </view>
      </view>
      <UiNote :tone="success ? 'green' : 'blue'">
        {{
          success
            ? '你的待办和提醒已同步更新。同学的完成状态不受影响。'
            : '标记完成仅表示你已自行办妥作业要求，云小铃不会自动提交作业。'
        }}
      </UiNote>
      <!-- 完成后的查看或撤销入口 -->
      <template v-if="success">
        <button
          class="btn primary"
          @click="returnToAssignment(id)"
        >
          查看作业详情
        </button>
        <button v-if="task.canHandle" class="btn secondary" :loading="busy" @click="reopen">
          撤销完成
        </button>
      </template>
      <template v-else-if="task.canHandle">
        <button class="btn primary" :loading="busy" :disabled="busy" @click="complete">
          确认完成
        </button>
        <button class="btn secondary" @click="returnToAssignment(id)">
          再检查一下
        </button>
      </template>
      <UiNote v-else tone="orange">已截止或课程已归档，当前无需处理。</UiNote>
    </template>
  </PageFrame>
</template>
