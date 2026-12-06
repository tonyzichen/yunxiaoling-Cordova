<script setup lang="ts">
import { ref, computed } from 'vue';
import { post } from '../api/client';
import type { QueryResult, Task } from '../api/types';
import { go, stamp, requireLogin } from '../composables/usePage';
import PageFrame from '../components/PageFrame.vue';
import RobotBanner from '../components/RobotBanner.vue';
import UiNote from '../components/UiNote.vue';
import TaskCard from '../components/TaskCard.vue';
import { formatMessageTimes } from '../utils/time';
const message = ref('一天内有哪些作业要完成？'),
  busy = ref(false),
  result = ref<QueryResult>(),
  error = ref(''),
  lastQuery = ref('');
const tasks = computed(() =>
  (result.value?.references || []).map(
    (r) =>
      ({
        ...r,
        id: r.assignmentId,
        asOf: r.asOf || result.value?.asOf,
      }) as Task,
  ),
);
const selectedCourseId = ref<string>();
async function query(courseId?: string) {
  if (busy.value) return;
  if (!message.value.trim()) {
    uni.showToast({ title: '请先输入查询内容', icon: 'none' });
    return;
  }
  if (!requireLogin()) return;
  busy.value = true;
  error.value = '';
  try {
    const r = await post<QueryResult>('/ai/chat', {
      mode: 'QUERY_ASSIGNMENTS',
      message: message.value,
      courseId: courseId || selectedCourseId.value,
      consent: true,
    });
    result.value = r;
    lastQuery.value = message.value;
    if (courseId) selectedCourseId.value = courseId;
  } catch (e) {
    error.value = e instanceof Error ? e.message : '查询未完成，请重试';
  } finally {
    busy.value = false;
  }
}
function editQuery() {
  result.value = undefined;
  selectedCourseId.value = undefined;
}
</script>
<template>
  <PageFrame :title="result ? '作业查询结果' : '作业智能查询'">
    <!-- 查询输入 -->
    <template v-if="!result">
      <RobotBanner title="查时间，也查作业要求" description="根据你有权查看的作业记录回答，并保留来源。" />
      <view class="card">
        <view class="h2">试着这样问</view>
        <view
          v-for="p in [
            '一天内有哪些作业要完成？',
            '本周还有几份作业没完成？',
            '实验报告有什么格式要求？',
            '本周未完成的作业里，哪些要求提交源代码？',
          ]"
          :key="p"
          class="prompt"
          @click="message = p"
        >
          {{ p }}
          <wd-icon name="arrow-right" size="14px" />
        </view>
      </view>
      <view class="card">
        <view class="field-label">
          查询内容
          <text class="required">*</text>
        </view>
        <view class="input textarea"><textarea v-model="message" :maxlength="2000" /></view>
        <button class="btn primary" :loading="busy" :disabled="busy" @click="query()">
          <wd-icon name="search" size="18px" />
          查询作业
        </button>
      </view>
    </template>
    <template v-else>
      <!-- 查询答案及依据 -->
      <view class="bubble me">{{ lastQuery }}</view>
      <view class="card">
        <view class="bot-label">
          <wd-icon name="chat" size="18px" />
          云小铃的回答
        </view>
        <view class="read-copy">{{ formatMessageTimes(result.reply) }}</view>
        <view v-if="result.explanation" class="read-copy" style="margin-top: 10px">
          {{ formatMessageTimes(result.explanation) }}
        </view>
        <view class="caption" style="margin-top: 12px">
          范围：{{ ({ ALL: '全部可访问作业（含历史）', CURRENT: '尚未截止的作业', PENDING: '尚未截止且未完成的作业', HISTORY: '已截止或已归档的作业' })[result.query.scope] }}
        </view>
        <view class="caption" style="margin-top: 6px">
          数据截至 {{ stamp(result.asOf) }}（北京时间）
          <template v-if="result.windowFrom || result.windowTo">
            · 截止范围 {{ result.windowFrom ? stamp(result.windowFrom) : '不限起点' }} —
            {{ result.windowTo ? stamp(result.windowTo) : '不限终点' }}
          </template>
          <template v-else> · 未限定截止时间范围</template>
        </view>
      </view>
      <view v-if="result.courseCandidates?.length" class="card">
        <view class="h2">选择要查询的课程</view>
        <button
          v-for="course in result.courseCandidates"
          :key="course.id"
          class="btn secondary"
          :disabled="busy"
          @click="query(course.id)"
        >
          {{ course.name }} · {{ course.teacherName || '教师未填' }} · #{{ course.id }}
        </button>
      </view>
      <view v-if="tasks.length" class="section">
        <text class="h2">真实作业来源 · {{ tasks.length }} 项</text>
      </view>
      <view v-for="(t, index) in tasks" :key="t.id" class="card">
        <TaskCard :task="t" first last reference />
        <view
          v-for="(evidence, evidenceIndex) in result.references[index]?.sourceEvidence"
          :key="evidenceIndex"
          class="query-evidence"
        >
          <view class="caption">
            {{ evidence.field === 'description' ? '当前作业说明' : evidence.field === 'title' ? '作业名称' : ['FORM', 'BACKFILL'].includes(result.references[index]?.sourceType || '') ? '保存的记录文字' : '来源文字' }}
          </view>
          <text selectable>{{ evidence.quote }}</text>
        </view>
      </view>
      <UiNote v-if="result.truncated" tone="orange">当前展示部分结果，可补充课程、时间或作业名称缩小范围。</UiNote>
      <UiNote>回答依据已保存记录；完成状态以你在本系统中的标记为准。</UiNote>
      <button class="btn primary" :loading="busy" :disabled="busy" @click="query()">
        <wd-icon name="search" size="18px" />
        按最新状态重新查询
      </button>
      <button class="btn secondary" :disabled="busy" @click="editQuery">修改查询</button>
      <view class="action-caption">重新查询后反映最新记录和个人完成状态。</view>
    </template>
    <UiNote v-if="error" tone="orange">{{ error }} 未修改任何作业，请稍后重新查询。</UiNote>
  </PageFrame>
</template>
<style scoped>
.query-evidence {
  margin-top: 12px;
  padding: 12px;
  border-left: 3px solid var(--yxl-primary, #247aff);
  background: var(--yxl-surface-muted, #f4f7fc);
  border-radius: 8px;
  font-size: var(--yxl-font-body);
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
