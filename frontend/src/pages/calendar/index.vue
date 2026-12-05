<script setup lang="ts">
import { ref, computed } from 'vue';
import { get, token } from '../../api/client';
import type { Agenda } from '../../api/types';
import { usePage, go, dateKey } from '../../composables/usePage';
import PageFrame from '../../components/PageFrame.vue';
import TaskCard from '../../components/TaskCard.vue';
import LoadState from '../../components/LoadState.vue';
import { useSession } from '../../stores/session';
import { exampleAgenda } from '../../utils/exampleAssignments';
const session = useSession();
const today = dateKey(Date.now()),
  month = ref(today.slice(0, 7)),
  selected = ref(today),
  data = ref<Agenda>();
const { loading, error, refresh } = usePage(async () => {
  const requestedMonth = month.value;
  if (!token()) {
    const [year, monthNumber] = requestedMonth.split('-').map(Number);
    data.value = exampleAgenda(requestedMonth + '-01', dateKey(Date.UTC(year, monthNumber, 0)));
    return;
  }
  const result = await get<Agenda>('/assignments/calendar?month=' + requestedMonth);
  if (requestedMonth === month.value) data.value = result;
}, false);
const days = computed(() => {
  const [y, m] = month.value.split('-').map(Number),
    first = new Date(Date.UTC(y, m - 1, 1)),
    len = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [
    ...Array((first.getUTCDay() + 6) % 7).fill(null),
    ...Array.from({ length: len }, (_, i) => `${month.value}-${String(i + 1).padStart(2, '0')}`),
  ];
});
const tasks = computed(() => data.value?.items.filter((a) => a.date === selected.value) || []);
function change(delta: number) {
  const [y, m] = month.value.split('-').map(Number),
    d = new Date(Date.UTC(y, m - 1 + delta, 1));
  month.value = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  selected.value = month.value + '-01';
  refresh();
}
</script>
<template>
  <PageFrame
    :title="session.authenticated ? '作业日历' : '示例作业日历'"
    demo-description="当前展示的是示例作业"
  >
    <!-- 月份和日期选择 -->
    <view class="card calendar-card">
      <view class="month">
        <button class="month-control month-previous" aria-label="上个月" @click="change(-1)">
          <wd-icon name="arrow-left" size="18px" />
        </button>
        <text class="bold">{{ month.replace('-', '年') }}月</text>
        <button class="month-control month-next" aria-label="下个月" @click="change(1)">
          <wd-icon name="arrow-right" size="18px" />
        </button>
      </view>
      <view class="calendar">
        <view v-for="w in ['一', '二', '三', '四', '五', '六', '日']" :key="w" class="weekday">
          {{ w }}
        </view>
        <view v-for="i in days.filter((d) => !d).length" :key="'empty-' + i" />
        <button
          v-for="d in days.filter(Boolean)"
          :key="d"
          class="calendar-day"
          role="button"
          :class="{ selected: selected === d }"
          :aria-label="d + (selected === d ? '，已选中' : '')"
          hover-class="day-pressed"
          @click="selected = d"
        >
          <text>{{ d ? Number(d.slice(-2)) : '' }}</text>
          <view v-if="data?.items.some((a) => a.date === d)" class="day-dot" />
        </button>
      </view>
    </view>
    <!-- 所选日期的作业 -->
    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <view class="section">
      <text class="h2">{{ selected.slice(5).replace('-', '月') }}日</text>
      <text class="caption">{{ tasks.length }} 份待办</text>
    </view>
    <view class="card">
      <TaskCard
        v-for="(t, index) in tasks"
        :key="t.id"
        :task="t"
        :first="index === 0"
        :last="index === tasks.length - 1"
      />
      <view v-if="!tasks.length" class="quiet">
        <wd-icon name="check" />
        当天暂无待完成作业
      </view>
    </view>
    <button class="btn secondary" @click="go('/pages-assignment/agenda')">
      <wd-icon name="calendar" size="18px" />
      查看未来七天
    </button>
  </PageFrame>
</template>
<style scoped>
.month {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}
.month-control {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
}
.month-control::after {
  border: 0;
}
.calendar {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 2px 0;
  text-align: center;
}
.weekday {
  color: #95a3b9;
  font-size: var(--yxl-font-meta);
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.calendar-day {
  width: 100%;
  min-width: 0;
  height: 38px;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font-size: var(--yxl-font-label);
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}
.calendar-day.selected {
  background: #247aff;
  color: white;
  border-radius: 11px;
}
.day-pressed {
  background: #edf4ff;
  border-radius: 11px;
}
.calendar-day::after {
  border: 0;
}
@media (max-width: 359px) {
  .calendar-card {
    padding-left: 8px;
    padding-right: 8px;
  }
}
.day-dot {
  position: absolute;
  height: 4px;
  width: 4px;
  border-radius: 50%;
  background: #247aff;
  bottom: 2px;
}
.selected .day-dot {
  background: white;
}
</style>
