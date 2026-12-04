<script setup lang="ts">
import AppIcon from '../../components/AppIcon.vue';
import { ref, computed } from 'vue';
import { get, token } from '../../api/client';
import type { Task, Notice, Page } from '../../api/types';
import { usePage, go } from '../../composables/usePage';
import PageFrame from '../../components/PageFrame.vue';
import TaskCard from '../../components/TaskCard.vue';
import LoadState from '../../components/LoadState.vue';
import HomePlanning from '../../components/HomePlanning.vue';
import UiNote from '../../components/UiNote.vue';
import { useSession } from '../../stores/session';
import { exampleAssignments } from '../../utils/exampleAssignments';

const session = useSession();

const data = ref<{
  pendingCount: number;
  dueSoonCount: number;
  nearDeadlineCount: number;
  pendingAssignments: Task[];
  asOf: string;
}>();
const messages = ref<Notice[]>([]);

const { loading, error, refresh } = usePage(async () => {
  if (!token()) {
    const now = Date.now();
    const pendingAssignments = exampleAssignments(now).filter((task) => task.isPending);
    data.value = {
      pendingCount: pendingAssignments.length,
      dueSoonCount: pendingAssignments.filter((task) => task.isDueSoon).length,
      nearDeadlineCount: pendingAssignments.filter((task) => task.isNearDeadline).length,
      pendingAssignments: pendingAssignments.slice(0, 3),
      asOf: new Date(now).toISOString(),
    };
    messages.value = [];
    return;
  }
  const [dashboard, notices] = await Promise.all([
    get<NonNullable<typeof data.value>>('/dashboard'),
    get<Page<Notice>>('/notifications?pageSize=3'),
  ]);
  data.value = dashboard;
  messages.value = notices.items;
}, false);

const day = computed(() => {
  const d = new Date(new Date(data.value?.asOf || Date.now()).getTime() + 8 * 3600000);
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 · 周${'日一二三四五六'[d.getUTCDay()]}`;
});
</script>
<template>
  <PageFrame title="云小铃" :tab="0" demo-description="点击登录体验本地 SQLite 数据持久化">
    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <template v-if="data && !loading && !error">
      <!-- 学习概览 -->
      <view class="home-banner">
        <view class="home-banner-copy">
          <text class="eyebrow">让学习更轻松</text>
          <view class="h1">{{ day }}</view>
          <view class="caption">未来三天有 {{ data.dueSoonCount }} 项作业截止</view>
          <view class="home-shortcuts">
            <button
              class="home-shortcut"
              aria-label="作业日历"
              hover-class="home-shortcut-pressed"
              @tap="go('/pages/calendar/index')"
            >
              <view class="home-shortcut-label">
                <wd-icon name="calendar" size="16px" />
                <text>日历</text>
              </view>
            </button>
            <button
              v-if="session.authenticated"
              class="home-shortcut"
              :aria-label="session.unread > 0 ? '消息中心，有未读消息' : '消息中心'"
              hover-class="home-shortcut-pressed"
              @tap="go('/pages-profile/notifications')"
            >
              <view class="home-shortcut-label">
                <view class="home-shortcut-icon">
                  <wd-icon name="notification" size="16px" />
                  <view v-if="session.unread > 0" class="home-unread-dot" />
                </view>
                <text>消息</text>
              </view>
            </button>
          </view>
        </view>
        <image class="home-art" src="/static/art/home.png" mode="aspectFit" />
      </view>

      <view class="stats">
        <view
          class="stat"
          hover-class="stat-pressed"
          @tap="go('/pages/assignment/list?status=NOT_COMPLETED')"
        >
          <text class="stat-number" style="color: #287bff">{{ data.pendingCount }}</text>
          <text class="stat-label">未完成</text>
        </view>
        <view
          class="stat"
          hover-class="stat-pressed"
          @tap="go('/pages/assignment/list?status=DUE_SOON')"
        >
          <text class="stat-number" style="color: #d58a22">{{ data.dueSoonCount }}</text>
          <text class="stat-label">三天内</text>
        </view>
        <view
          class="stat"
          hover-class="stat-pressed"
          @tap="go('/pages/assignment/list?status=NEAR_DEADLINE')"
        >
          <text class="stat-number" style="color: #e4515c">{{ data.nearDeadlineCount }}</text>
          <text class="stat-label">一天内</text>
        </view>
      </view>

      <!-- 规划与待办 -->
      <HomePlanning v-if="session.authenticated" />
      <view class="section">
        <text class="h2">{{ session.authenticated ? '待完成作业' : '示例作业' }}</text>
        <view>
          <button class="section-action" @tap="go('/pages/assignment/list?status=ALL')">全部作业 ›</button>
        </view>
      </view>
      <view class="card">
        <TaskCard
          v-for="(task, index) in data.pendingAssignments"
          :key="task.id"
          :task="task"
          :first="index === 0"
          :last="index === data.pendingAssignments.length - 1"
        />
        <view v-if="!data.pendingAssignments.length" class="empty">
          <image src="/static/art/student.png" mode="aspectFit" />
          暂无待完成作业
        </view>
      </view>

      <view class="section"><text class="h2">快捷添加</text></view>
      <view class="quick">
        <view class="quick-card" @click="go('/pages-ai/assistant?intent=CREATE_ASSIGNMENT')">
          <AppIcon name="robot" :size="23" />
          <text class="bold">AI 帮我记作业</text>
          <view class="caption">文字、拍照或原生语音</view>
        </view>
        <view class="quick-card" @click="go('/pages-assignment/editor')">
          <wd-icon name="add" color="#247aff" size="23px" />
          <text class="bold">手动新增</text>
          <view class="caption">写入本地 SQLite</view>
        </view>
      </view>

      <!-- 最近本地提醒动态 -->
      <template v-if="session.authenticated && messages.length">
        <view class="section">
          <text class="h2">最近提醒</text>
          <text class="link" @click="go('/pages-profile/notifications')">消息中心 ›</text>
        </view>
        <view class="card">
          <view
            v-for="m in messages"
            :key="m.id"
            class="feed"
            @click="go('/pages-profile/notifications')"
          >
            <wd-icon name="notification" color="#5088d7" size="19px" />
            <view class="feed-copy">
              <text class="bold">{{ m.title }}</text>
              <view class="muted">{{ m.body }}</view>
            </view>
          </view>
        </view>
      </template>

      <UiNote tone="orange" icon="time">
        一天内截止的作业请优先处理。可在作业详情中一键导出至手机系统日历。
      </UiNote>
    </template>
  </PageFrame>
</template>
<style scoped>
.home-shortcuts {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 8px;
}
.home-shortcut {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 64px;
  width: 64px;
  height: 44px;
  padding: 0;
  margin: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #247aff;
  font-size: 14px;
  line-height: 20px;
}
.home-shortcut::after {
  border: 0;
}
.home-shortcut-label {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 6px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.8);
  white-space: nowrap;
}
.home-shortcut-pressed .home-shortcut-label {
  background: #fff;
}
.home-shortcut-icon {
  position: relative;
  display: flex;
  align-items: center;
}
.home-unread-dot {
  position: absolute;
  top: -1px;
  right: -2px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #e4515c;
}
</style>
