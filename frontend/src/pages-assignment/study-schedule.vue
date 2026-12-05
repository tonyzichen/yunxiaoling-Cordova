<script setup lang="ts">
import PageFrame from '../components/PageFrame.vue';
import PlanningBoard from './components/PlanningBoard.vue';
</script>
<template>
  <PageFrame account-only title="课表与作业时间"><PlanningBoard schedule-only /></PageFrame>
</template>
