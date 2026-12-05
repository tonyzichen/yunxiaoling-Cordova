<script setup lang="ts">
/** @description 编辑以分钟为单位的作业估时。 */
import { computed } from 'vue';
import { estimateMinutesHint, validEstimateInput } from '../utils/assignmentEstimate';

const props = defineProps<{
  modelValue: string;
  disabled?: boolean;
  personal?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const invalid = computed(() => !validEstimateInput(props.modelValue));
const inputValue = computed({
  get: () => props.modelValue,
  set: (value: string | number) => emit('update:modelValue', String(value)),
});
</script>

<template>
  <view class="field">
    <view class="field-label">
      {{ personal ? '个人预计完成时间' : '预计完成时间' }}
      <text class="optional">选填</text>
    </view>
    <view class="input estimate-input">
      <input
        class="estimate-value"
        v-model="inputValue"
        :disabled="disabled"
        type="number"
        maxlength="8"
        :placeholder="personal ? '留空使用作业默认估时' : '将自动估算'"
      />
      <text class="caption">分钟</text>
    </view>
    <view v-if="invalid" class="hint red-text">{{ estimateMinutesHint }}</view>
    <view v-else-if="!modelValue" class="caption">
      {{ personal ? '以 10 分钟为单位' : '以 10 分钟为单位。留空时，保存后将使用作业名称和说明进行云端 AI 估时。' }}
    </view>
  </view>
</template>

<style scoped>
.estimate-input {
  display: flex;
  align-items: center;
  gap: 8px;
}
.estimate-value {
  flex: 1;
  min-width: 0;
}
</style>
