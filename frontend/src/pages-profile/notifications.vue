<script setup lang="ts">
import { ref, computed } from 'vue';
import { get, post } from '../api/client';
import type { Notice, Page } from '../api/types';
import { usePage, useAction, go, stamp } from '../composables/usePage';
import { usePagination } from '../composables/usePagination';
import { useSession } from '../stores/session';
import PageFrame from '../components/PageFrame.vue';
import UiNote from '../components/UiNote.vue';
import LoadState from '../components/LoadState.vue';
import { formatDeadlineReminder } from '../utils/time';
const tab = ref('ALL');
const { busy, act } = useAction();
const session = useSession();
const { rows, page, hasMore: more, first, more: append, updateRows } = usePagination(
  (next) => get<Page<Notice>>('/notifications?pageSize=30&page=' + next),
  () => '',
);
const { loading, error, refresh } = usePage(
  () => first(),
  true,
  { autoRefresh: () => page.value === 1 && !busy.value },
);
const filtered = computed(() =>
  rows.value.filter(
    (n) =>
      tab.value === 'ALL' ||
      (tab.value === 'UNREAD' && !n.readAt) ||
      (tab.value === 'DEADLINE' && n.kind === 'DEADLINE') ||
      (tab.value === 'OVERDUE_RISK' && n.kind === 'OVERDUE_RISK'),
  ),
);
async function open(n: Notice) {
  await act(async () => {
    await post('/notifications/' + n.id + '/read');
    n.readAt = new Date().toISOString();
    updateRows();
    session.refreshUnread();
    if (n.kind === 'OVERDUE_RISK') go('/pages-assignment/plan');
    else if (n.assignmentId) go('/pages/assignment/detail?id=' + n.assignmentId);
    else if (n.courseId) go('/pages/course/detail?id=' + n.courseId);
  });
}
async function allRead() {
  await act(async () => {
    await post('/notifications/read-all');
    await refresh();
    session.refreshUnread();
  });
}
async function next() {
  await act(append);
}
</script>
<template>
  <PageFrame account-only title="消息中心">
    <view class="tabs">
      <view
        v-for="s in [
          ['ALL', '全部'],
          ['UNREAD', '未读'],
          ['DEADLINE', '截止提醒'],
          ['OVERDUE_RISK', '风险预警'],
        ]"
        :key="s[0]"
        class="tab"
        :class="{ active: tab === s[0] }"
        @click="tab = s[0]"
      >
        {{ s[1] }}
      </view>
    </view>
    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <view v-if="!loading && !error" class="card">
      <view v-for="n in filtered" :key="n.id" class="feed" @click="open(n)">
        <wd-icon
          :name="n.kind === 'REVIEWED' ? 'check' : n.kind === 'DEADLINE' ? 'time' : 'notification'"
          size="19px"
          color="#5088d7"
        />
        <view class="feed-copy">
          <view class="spread">
            <text class="bold">{{ n.title }}</text>
            <text v-if="!n.readAt" class="tag blue">未读</text>
          </view>
          <view class="muted">{{ n.kind === 'DEADLINE' ? formatDeadlineReminder(n.body) : n.body }}</view>
          <text class="caption">{{ stamp(n.createdAt) }}</text>
        </view>
      </view>
      <view v-if="!filtered.length" class="empty">
        暂无{{ tab === 'UNREAD' ? '未读' : '' }}消息
      </view>
    </view>
    <button v-if="more" class="btn secondary" :disabled="busy" @click="next">加载更多消息</button>
    <button class="btn secondary" :loading="busy" @click="allRead">全部标为已读</button>
    <UiNote>
      Android 系统通知需在系统设置中授权，且仅在作业未完成、未截止时发送。站内消息可在这里查看；旧消息中的已截止作业按历史只读展示。
    </UiNote>
  </PageFrame>
</template>
