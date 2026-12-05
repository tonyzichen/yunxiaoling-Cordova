<script setup lang="ts">
import { ref, computed } from 'vue';
import { get, token } from '../api/client';
import type { Agenda } from '../api/types';
import { usePage, dateKey } from '../composables/usePage';
import PageFrame from '../components/PageFrame.vue';
import TaskCard from '../components/TaskCard.vue';
import UiNote from '../components/UiNote.vue';
import LoadState from '../components/LoadState.vue';
import { useSession } from '../stores/session';
import { exampleAgenda } from '../utils/exampleAssignments';
const session = useSession();
const data = ref<Agenda>();
const { loading, error, refresh } = usePage(async () => {
  if (token()) data.value = await get<Agenda>('/assignments/agenda');
  else {
    const now = Date.now();
    data.value = exampleAgenda(dateKey(now), dateKey(now + 6 * 86400000), now);
  }
}, false);
const dates = computed(() =>
  Array.from({ length: 7 }, (_, i) =>
    dateKey(
      new Date((data.value?.from || dateKey(Date.now())) + 'T00:00:00+08:00').getTime() +
        i * 86400000,
    ),
  ),
);
function dayLabel(day: string) {
  return `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`;
}
const sections = computed(() => {
  if (!data.value) return [];
  const groups = dates.value
    .filter((day) => data.value!.items.some((a) => a.date === day))
    .map((day) => ({
      key: day,
      label:
        (day === data.value!.from
          ? '今天'
          : '周' + '日一二三四五六'[new Date(day + 'T00:00:00Z').getUTCDay()]) +
        ' · ' +
        dayLabel(day),
      items: data.value!.items.filter((a) => a.date === day),
    }));
  const last = groups[groups.length - 1]?.key;
  const start = last ? dates.value.indexOf(last) + 1 : 0;
  if (start < dates.value.length) {
    const from = dates.value[start],
      to = dates.value[dates.value.length - 1];
    groups.push({
      key: 'empty',
      label: from === to ? dayLabel(from) : dayLabel(from) + '—' + dayLabel(to),
      items: [],
    });
  }
  return groups;
});
</script>
<template>
  <PageFrame :title="session.authenticated ? '未来七天' : '未来七天 · 示例作业'">
    <UiNote icon="calendar">
      {{ data?.from }}—{{ data?.to }} 未来七天尚未截止的未完成作业。已截止作业不再进入处理范围。
    </UiNote>
    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <template v-if="data">
      <view v-for="section in sections" :key="section.key">
        <view class="section">
          <text class="h2">{{ section.label }}</text>
          <text v-if="section.items.length" class="caption">{{ section.items.length }} 份</text>
        </view>
        <view class="card">
          <TaskCard
            v-for="(t, index) in section.items"
            :key="t.id"
            :task="t"
            :first="index === 0"
            :last="index === section.items.length - 1"
          />
          <view v-if="!section.items.length" class="quiet">
            <wd-icon name="check" />
            暂无待完成作业
          </view>
        </view>
      </view>
      <view class="action-caption">完成或截止后退出待办。归档课程停止提醒，历史记录保留。</view>
    </template>
  </PageFrame>
</template>
