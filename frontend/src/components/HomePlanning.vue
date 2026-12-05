<script setup lang="ts">
/** @description 展示首页近期规划和高风险作业。 */
import { computed, onMounted, ref } from 'vue';
import { token } from '../api/client';
import type { Plan, Risk } from '../api/planning';
import { estimateStatus, getPlanningGrid, getPlanningPreview, rebuildPlanning } from '../api/planning';
import { go, usePage } from '../composables/usePage';
import { upcomingPlanningDays } from '../utils/planningAgenda';
import { dateKey, deadlineLabel } from '../utils/time';

const riskPreviewLimit = 2;
const plan = ref<Plan>();
let identity = '';
let started = false;
const { loading, error, refresh } = usePage(async () => {
  started = true;
  if (identity !== token()) {
    plan.value = undefined;
    identity = token();
  }
  const preview = await getPlanningPreview();
  if (preview) plan.value = preview;
  else {
    // 新账号需要先初始化周表，后续只读取已有计划。
    await getPlanningGrid();
    plan.value = await rebuildPlanning();
  }
});
// 首页内容可能在首次 onShow 后才挂载，需补触发加载。
onMounted(() => {
  if (!started) void refresh();
});
const days = computed(() => (plan.value ? upcomingPlanningDays(plan.value) : []));
const highRisks = computed(() =>
  (plan.value?.risks ?? [])
    .filter((risk) => risk.level === 'HIGH')
    .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt)),
);

function riskDeadline(dueAt: string, asOf: string) {
  const date = dateKey(dueAt);
  const now = Date.parse(asOf);
  const day = 24 * 60 * 60 * 1000;
  if (date === dateKey(now)) return '今天截止';
  if (date === dateKey(now + day)) return '明天截止';
  if (date === dateKey(now + 2 * day)) return '后天截止';
  return deadlineLabel(dueAt, asOf) + ' 截止';
}

function riskReason(risk: Risk) {
  if (risk.continuousConflict) return '连续作业时段不足';
  if (
    risk.cumulativeMinutes != null &&
    risk.availableMinutes != null &&
    risk.cumulativeMinutes > risk.availableMinutes
  ) {
    return '作业时间不足';
  }
  return risk.explanation;
}
</script>

<template>
  <view class="home-planning">
    <!-- 高风险作业预览 -->
    <view v-if="plan && !loading && !error && highRisks.length" class="card risk-card">
      <view class="risk-heading">
        <view class="risk-symbol"><wd-icon name="warning" size="24px" /></view>
        <view>
          <text class="risk-heading-title">作业风险提醒</text>
          <text class="risk-count">{{ highRisks.length }} 项作业需要关注</text>
        </view>
      </view>
      <view class="risk-list">
        <button
          v-for="risk in highRisks.slice(0, riskPreviewLimit)"
          :key="risk.assignmentId"
          class="risk-item"
          @click="go('/pages/assignment/detail?id=' + risk.assignmentId)"
        >
          <view class="risk-file"><wd-icon name="file" size="16px" /></view>
          <view class="risk-copy">
            <text class="risk-title">{{ risk.title }}</text>
            <text class="risk-reason">
              {{ riskDeadline(risk.dueAt, plan.asOf) }} · {{ riskReason(risk) }}
            </text>
          </view>
          <wd-icon name="arrow-right" size="14px" color="#72809a" />
        </button>
      </view>
      <view v-if="highRisks.length > riskPreviewLimit" class="risk-overflow">
        还有 {{ highRisks.length - riskPreviewLimit }} 项风险
      </view>
      <button class="risk-action" @click="go('/pages-assignment/plan')">
        查看风险并调整规划 ›
      </button>
    </view>
    <!-- 近期安排预览 -->
    <view class="section planning-heading">
      <text class="h2">智能规划</text>
      <button class="planning-more section-action" @click="go('/pages-assignment/plan')">
        更多规划 ›
      </button>
    </view>
    <view class="card planning-preview">
      <view v-if="loading" class="caption planning-state">正在加载作业安排…</view>
      <view v-else-if="error" class="planning-state">
        <text class="caption">{{ error }}</text>
        <button class="planning-retry" @click="refresh">重新加载</button>
      </view>
      <template v-else-if="plan">
        <view v-if="!days.length" class="empty planning-empty">
          <image src="/static/art/planning-empty.webp" mode="aspectFit" />
          <text>未来14天暂无安排</text>
          <text v-if="plan.tasks.length" class="caption planning-hint">
            有待完成作业，可进入更多规划查看待安排事项。
          </text>
        </view>
        <view
          v-for="(day, index) in days"
          :key="day.date"
          class="planning-day"
          :class="{ 'planning-day-first': index === 0 }"
        >
          <view class="planning-date">
            <text class="bold">{{ day.label }} · {{ day.dateLabel }}</text>
            <text class="caption">{{ day.minutes }} 分钟</text>
          </view>
          <button
            v-for="item in day.items"
            :key="item.key"
            class="planning-item"
            @click="go('/pages/assignment/detail?id=' + item.task.assignmentId)"
          >
            <view class="planning-slot">
              <text>{{ item.slotLabel }}</text>
              <text>{{ Math.round(item.minutes) }} 分钟</text>
            </view>
            <text class="planning-title">{{ item.task.title }}</text>
            <text v-if="estimateStatus(item.task)" class="caption">
              {{ estimateStatus(item.task) }}
            </text>
            <text v-if="item.task.compressed" class="planning-compressed">赶工安排</text>
          </button>
        </view>
      </template>
    </view>
  </view>
</template>

<style scoped>
.risk-card {
  margin: 14px 0 0;
  padding: 13px 14px 2px;
  border-color: #f7bc82;
  background: #fff2e5;
}
.risk-heading {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
  color: #8c3f13;
}
.risk-heading-title,
.risk-count,
.risk-title,
.risk-reason {
  display: block;
}
.risk-heading-title {
  font-size: 16px;
  font-weight: 700;
}
.risk-count {
  margin-top: 2px;
  font-size: 13px;
}
.risk-symbol,
.risk-file {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  border-radius: 9px;
}
.risk-symbol {
  width: 36px;
  height: 36px;
  background: #ffe5cc;
  color: #b75008;
}
.risk-file {
  width: 28px;
  height: 28px;
  background: #e8f1ff;
  color: #2470cc;
}
.risk-list {
  border-radius: 12px;
  overflow: hidden;
  background: #fffaf5;
}
.risk-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 48px;
  margin: 0;
  padding: 8px 10px;
  border: 0;
  border-radius: 0;
  background: transparent;
  line-height: 1.4;
  text-align: left;
  white-space: normal;
}
.risk-item + .risk-item {
  border-top: 1px solid #f2e5d9;
}
.risk-copy {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.risk-title {
  color: #17284c;
  font-size: 14px;
  font-weight: 600;
}
.risk-reason,
.risk-overflow {
  color: #924417;
  font-size: 12px;
}
.risk-reason {
  margin-top: 2px;
}
.risk-overflow {
  margin-top: 8px;
  text-align: center;
}
.risk-action {
  width: 100%;
  min-height: 44px;
  margin: 0;
  padding: 10px 0;
  border: 0;
  background: transparent;
  color: #175cb8;
  font-size: 14px;
  font-weight: 600;
  line-height: 24px;
}
.risk-item::after,
.risk-action::after {
  border: 0;
}
.planning-heading {
  margin-bottom: 6px;
}
.planning-retry {
  background: transparent;
  color: #247aff;
  border: 0;
  margin: 0;
  padding: 10px 0;
  min-height: 44px;
  line-height: 24px;
  font-size: 14px;
}
.planning-retry::after,
.planning-item::after {
  border: 0;
}
.planning-preview {
  padding: 4px 16px;
}
.planning-state {
  padding: 14px 0;
}
.planning-empty image {
  width: 170px;
  height: 135px;
  display: block;
  margin: 0 auto 12px;
}
.planning-hint {
  display: block;
  margin-top: 4px;
}
.planning-day {
  border-top: 1px solid #dbe6f3;
  padding: 12px 0 4px;
}
.planning-day-first {
  border-top: 0;
}
.planning-date,
.planning-slot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.planning-date {
  flex-wrap: wrap;
  font-size: 14px;
  color: #17284c;
  margin-bottom: 4px;
}
.planning-item {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  width: 100%;
  margin: 0;
  padding: 10px 0;
  border: 0;
  border-top: 1px solid #edf2f8;
  border-radius: 0;
  background: transparent;
  text-align: left;
  line-height: 1.6;
  white-space: normal;
  overflow-wrap: anywhere;
}
.planning-slot {
  color: #61758e;
  font-size: 13px;
}
.planning-title {
  font-size: 16px;
  color: #17284c;
}
.planning-compressed {
  color: #a9681e;
  font-size: 12px;
}
</style>
