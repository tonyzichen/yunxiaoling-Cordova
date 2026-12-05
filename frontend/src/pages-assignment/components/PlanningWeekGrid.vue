<script setup lang="ts">
import { computed } from 'vue';
import type { GridCell, TimeUse } from '../../api/planning';

const props = defineProps<{ cells: GridCell[]; tab: 'work' | 'course'; busy: boolean }>();
const emit = defineEmits<{ select: [cell: GridCell] }>();
const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
const labels: Record<TimeUse, string> = { CLASS: '上课', WORK: '作业', FREE: '空闲' };
const rowNames = ['上午一', '上午二', '下午一', '下午二', '晚上一', '晚上二'];
const days = computed(() => props.cells.slice(0, 7));
const rows = computed(() => rowNames.map((label, index) => ({
  label,
  separator: index === 2 || index === 4,
  cells: props.cells.slice(index * 7, index * 7 + 7),
})));

function style(cell: GridCell) {
  return props.tab === 'work' ? cell.state : cell.courses.length || cell.needsReview ? 'CLASS' : 'FREE';
}
function label(cell: GridCell) {
  return props.tab === 'work' ? labels[cell.state] : cell.courses[0] || (cell.needsReview ? '待核对' : '无课');
}
</script>

<template>
  <view class="week-grid">
    <view />
    <view v-for="(day, index) in days" :key="day.date" class="day">
      <text>周{{ weekdays[index] }}</text>
      <text>{{ day.date.slice(-2) }}</text>
    </view>
    <template v-for="row in rows" :key="row.label">
      <view v-if="row.separator" class="separator" />
      <view class="row-label">
        <text>{{ row.label.slice(0, 2) }}</text>
        <text>{{ row.label.slice(2) }}</text>
      </view>
      <button
        v-for="cell in row.cells"
        :key="cell.date"
        class="time-cell"
        :class="style(cell)"
        :disabled="busy"
        :aria-label="'周' + weekdays[cell.weekday - 1] + cell.label + labels[cell.state]"
        @click="emit('select', cell)"
      >
        <text>{{ label(cell) }}</text>
        <text v-if="cell.needsReview" class="cell-detail">待核对</text>
        <text v-else-if="tab === 'work' && cell.conflict" class="cell-detail">课程重叠</text>
        <text v-else-if="tab === 'work' && cell.state === 'WORK'" class="cell-detail">90分</text>
      </button>
    </template>
  </view>
</template>

<style scoped>
.CLASS {
  background: #edf0f4;
  color: #576272;
}
.WORK {
  background: #e0f5e9;
  color: #156640;
}
.FREE {
  background: #e3f0ff;
  color: #215a9e;
}
.time-cell::after {
  border: 0;
}
.week-grid {
  display: grid;
  grid-template-columns: 28px repeat(7, minmax(0, 1fr));
  gap: 3px;
}
.day {
  display: flex;
  flex-direction: column;
  align-items: center;
  color: #61758e;
  font-size: 12px;
  margin-bottom: 6px;
}
.row-label {
  display: flex;
  flex-direction: column;
  justify-content: center;
  color: #61758e;
  font-size: 12px;
}
.time-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 5px 1px;
  min-height: 64px;
  width: 100%;
  margin: 0;
  border: 0;
  border-radius: 7px;
  font-size: 12px;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.cell-detail {
  font-size: 10px;
  white-space: nowrap;
  line-height: 1.3;
}
.separator {
  grid-column: 1/-1;
  height: 1px;
  background: #dbe6f3;
  margin: 8px 0;
}
</style>
