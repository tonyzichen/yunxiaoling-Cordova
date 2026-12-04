<script setup lang="ts">
/** @description 通过 v-model 管理同意状态。 */
const props = withDefaults(defineProps<{ modelValue: boolean; uncheckedColor?: string }>(), {
  uncheckedColor: '#93a4ba',
});
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
function toggle() {
  emit('update:modelValue', !props.modelValue);
}
</script>
<template>
  <view class="consent-checkbox" @tap="toggle">
    <view
      class="consent-icon"
      :class="{ 'is-checked': modelValue }"
      :style="{
        borderColor: modelValue ? '#247aff' : uncheckedColor,
        backgroundColor: modelValue ? '#247aff' : 'transparent',
      }"
    >
      <view v-if="modelValue" class="consent-mark" />
    </view>
    <view class="consent-text"><slot /></view>
  </view>
</template>
<style scoped>
.consent-checkbox {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--yxl-font-secondary);
  line-height: 1.8;
}
.consent-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 18px;
  height: 18px;
  box-sizing: border-box;
  border: 1px solid;
  border-radius: 50%;
  line-height: 1;
}
.consent-mark {
  width: 5px;
  height: 9px;
  margin-top: -2px;
  border-right: 2px solid white;
  border-bottom: 2px solid white;
  transform: rotate(45deg);
}
.consent-text {
  flex: 1;
  min-width: 0;
}
</style>
