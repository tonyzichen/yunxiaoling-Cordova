<script setup lang="ts">
/** @description 以北京时间编辑作业截止时间。 */
import { computed, ref } from 'vue';
import { toPickerTimestamp, fromPickerTimestamp, stamp } from '../utils/time';
const props = defineProps<{
  modelValue: string | null | undefined;
  warn?: boolean;
  defaultEndOfDay?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

function defaultPickerTimestamp() {
  const now = Date.now();
  if (!props.defaultEndOfDay) return toPickerTimestamp(now + 3600000);
  const pickerNow = toPickerTimestamp(now);
  const date = new Date(pickerNow);
  date.setHours(23, 59, 0, 0);
  if (date.getTime() <= pickerNow) date.setDate(date.getDate() + 1);
  return date.getTime();
}

const fallback = ref(defaultPickerTimestamp());
const timestamp = computed({
  get: () =>
    props.modelValue
      ? toPickerTimestamp(new Date(props.modelValue).getTime())
      : fallback.value,
  set: (v: number) => emit('update:modelValue', fromPickerTimestamp(v)),
});
function refreshDefault() {
  if (!props.modelValue) fallback.value = defaultPickerTimestamp();
}
</script>
<template>
  <wd-datetime-picker
    v-model="timestamp"
    type="datetime"
    title="截止时间（北京时间）"
    @open="refreshDefault"
  >
    <view class="input" :class="{ 'warn-input': warn }">
      <text>{{ modelValue ? stamp(modelValue) : '请选择明确的截止时间' }}</text>
      <wd-icon name="arrow-right" color="#a4b5cb" size="14px" />
    </view>
  </wd-datetime-picker>
</template>
