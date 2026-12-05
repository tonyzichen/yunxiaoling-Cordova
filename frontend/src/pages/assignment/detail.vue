<script setup lang="ts">
import { ref, computed } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { get, post, del, idempotencyKey, token } from '../../api/client';
import type { Task, Page } from '../../api/types';
import { methodLabels } from '../../api/types';
import { usePage, useAction, go, stamp, confirm } from '../../composables/usePage';
import PageFrame from '../../components/PageFrame.vue';
import CourseHero from '../../components/CourseHero.vue';
import UiNote from '../../components/UiNote.vue';
import LoadState from '../../components/LoadState.vue';
import { exampleAssignments } from '../../utils/exampleAssignments';
import { useSession } from '../../stores/session';
import { formatRecordedSource } from '../../utils/time';
import {
  addAssignmentToCalendar,
  shareNativeText,
  triggerNativeVibration,
} from '../../native/yunxiaolingPlugin';

const session = useSession();
const id = ref('');
const task = ref<Task>();
const changes = ref(0);

onLoad((q) => {
  id.value = q?.id || '';
});

const { busy, act } = useAction();
const example = computed(() => exampleAssignments().find((item) => item.id === id.value));

const { loading, error, refresh } = usePage(async () => {
  if (example.value || !token()) {
    task.value = example.value;
    return;
  }
  task.value = await get<Task>('/assignments/' + id.value);
  changes.value = Number((await get<Page<unknown>>('/assignments/' + id.value + '/changes')).total);
}, false);

const expired = computed(
  () => !!task.value && (task.value.isExpired || Date.parse(task.value.dueAt || '') <= Date.now()),
);
const canModify = computed(() => !!task.value?.canEdit && !example.value);

async function reopen() {
  if (!(await confirm('撤销后将恢复未完成，并重新开启本地截止提醒。', '撤销完成'))) return;
  await act(async () => {
    task.value = await post<Task>('/assignments/' + id.value + '/reopen', {}, idempotencyKey());
  });
  await refresh();
}

async function remove() {
  if (!task.value || !canModify.value || !(await confirm('确认从本地 SQLite 删除这项作业？')))
    return;
  await act(async () => {
    await del('/assignments/' + id.value, { expectedVersion: task.value!.version });
    go('/pages/assignment/list');
  });
}

function showChanges() {
  uni.showModal({
    title: '作业更新记录',
    content: '共 ' + changes.value + ' 次内容更新。最新更新时间：' + stamp(task.value?.updatedAt),
    showCancel: false,
  });
}

async function exportCalendar() {
  if (!task.value) return;
  const dueMs = Date.parse(task.value.dueAt || '');
  if (!Number.isFinite(dueMs)) {
    uni.showToast({ title: '截止时间无效，无法导出', icon: 'none' });
    return;
  }
  await act(async () => {
    const methodLabel = task.value!.submissionMethod
      ? methodLabels[task.value!.submissionMethod]
      : '其他';
    const res = await addAssignmentToCalendar({
      title: `【${task.value!.courseName}】${task.value!.title}`,
      description: `提交方式：${methodLabel}\n${task.value!.description || ''}`.trim(),
      startTimeMs: dueMs - 30 * 60_000,
      endTimeMs: dueMs,
      location: methodLabel,
    });
    void triggerNativeVibration(80);
    uni.showToast({
      title: res.mode === 'native' ? '已调起手机系统日历' : '已导出 .ics 日历文件',
      icon: 'success',
    });
  });
}

async function shareAssignment() {
  if (!task.value) return;
  const methodLabel = task.value.submissionMethod
    ? methodLabels[task.value.submissionMethod]
    : '其他';
  const text = [
    `【云小铃作业提醒】${task.value.title}`,
    `课程：${task.value.courseName}`,
    `截止时间：${stamp(task.value.dueAt)}`,
    `提交方式：${methodLabel}`,
    task.value.description ? `说明：${task.value.description}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  await act(async () => {
    const res = await shareNativeText({ title: task.value!.title, text });
    if (res.copied) {
      uni.showToast({ title: '作业信息已复制到剪贴板', icon: 'success' });
    } else if (res.shared) {
      uni.showToast({ title: '已调起系统分享', icon: 'success' });
    }
  });
}
</script>
<template>
  <PageFrame :title="example ? '示例作业详情' : '作业详情'">
    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <view v-if="!loading && !session.authenticated && !example" class="card">
      <view class="quiet">登录后可查看本地保存的作业详情。</view>
      <button class="btn primary" @click="go('/pages/auth/login')">登录 / 演示体验</button>
    </view>

    <template v-if="task && !error">
      <view class="card">
        <CourseHero
          :color="task.courseColor"
          :name="task.courseName"
          :teacher="task.teacherName"
          :clickable="!example"
          @open="go('/pages/course/detail?id=' + task.courseId)"
        >
          <template #badge>
            <wd-icon v-if="!example" name="arrow-right" size="18px" color="#8b9fba" />
          </template>
        </CourseHero>
        <view class="spread" style="margin: 13px 0 20px">
          <text class="h2">{{ task.title }}</text>
          <text class="tag" :class="task.completionStatus === 'COMPLETED' ? 'green' : 'blue'">
            {{ task.completionStatus === 'COMPLETED' ? '已完成' : '未完成' }}
          </text>
        </view>
        <view class="row">
          <text class="row-label">截止时间</text>
          <text class="row-value" :class="{ 'red-text': task.isNearDeadline }">
            {{ stamp(task.dueAt) }}
          </text>
        </view>
        <view class="row">
          <text class="row-label">提交方式</text>
          <text class="row-value">
            {{ task.submissionMethod ? methodLabels[task.submissionMethod] : '' }}
          </text>
        </view>
        <view class="row">
          <text class="row-label">数据存储</text>
          <text class="row-value">
            {{ example ? '示例数据' : '本地 SQLite 持久化' }}
          </text>
        </view>
      </view>

      <!-- Cordova 自定义插件原生操作区 -->
      <view class="native-actions">
        <button class="btn secondary native-btn" :disabled="busy" @click="exportCalendar">
          <wd-icon name="calendar" size="16px" />
          导出到手机日历
        </button>
        <button class="btn secondary native-btn" :disabled="busy" @click="shareAssignment">
          <wd-icon name="share" size="16px" />
          分享作业信息
        </button>
      </view>

      <view class="section"><text class="h2">作业说明</text></view>
      <view class="card read-copy">{{ task.description || '暂无额外说明' }}</view>

      <template v-if="task.sourceText">
        <view class="section"><text class="h2">来源文字</text></view>
        <view class="card read-copy">
          <text selectable>{{ formatRecordedSource(task.sourceText, task.sourceType) }}</text>
        </view>
      </template>

      <UiNote>
        {{
          example
            ? '示例作业仅供浏览，登录后可自由新增与编辑。'
            : task.isArchived
              ? '课程已归档，当前仅可查看保留历史。'
              : expired
                ? '已截止，无需处理。原完成状态与记录已保留。'
                : '未完成且未截止的作业会自动同步到 Android 原生定时提醒。'
        }}
      </UiNote>

      <view v-if="!example" class="card">
        <view class="menu" @click="showChanges">
          <text>作业更新记录</text>
          <text class="menu-value">{{ changes }} 次更新 ›</text>
        </view>
      </view>

      <view v-if="task.canHandle && !expired" class="safe-actions">
        <button
          v-if="task.completionStatus === 'NOT_COMPLETED'"
          class="btn primary"
          @click="go('/pages-assignment/complete?id=' + task.id)"
        >
          <wd-icon name="check" size="18px" />
          标记完成
        </button>
        <button v-else class="btn secondary" :loading="busy" @click="reopen">撤销完成</button>
      </view>

      <button
        v-if="canModify"
        class="btn secondary"
        @click="go('/pages-assignment/editor?id=' + task.id)"
      >
        编辑作业
      </button>
      <button
        v-if="canModify"
        class="btn secondary delete-action"
        :disabled="busy"
        @click="remove"
      >
        删除作业
      </button>
    </template>
  </PageFrame>
</template>
<style scoped>
.native-actions {
  display: flex;
  gap: 10px;
  margin: 12px 0;
}
.native-btn {
  flex: 1;
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 14px;
}
</style>
