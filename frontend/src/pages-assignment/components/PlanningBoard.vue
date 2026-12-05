<script setup lang="ts">
/** @description 管理规划结果、课表网格及作业安排。 */
import { computed, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { ApiError, idempotencyKey, post, put, request, token, uploadImage } from '../../api/client';
import type { GridCell, Plan, PlanTask, TimeUse } from '../../api/planning';
import { estimateStatus, getPlanningPreview, rebuildPlanning } from '../../api/planning';
import { dateKey, deadlineLabel } from '../../utils/time';
import { planningPlacements, planningSlotNames, planningAgenda } from '../../utils/planningAgenda';
import { confirm, go, useAction, usePage } from '../../composables/usePage';
import { pickImageAsDataUrl } from '../../native/camera';
import { usePlanningWeek } from '../../composables/usePlanningWeek';
import LoadState from '../../components/LoadState.vue';
import PlanningWeekGrid from './PlanningWeekGrid.vue';
import EstimateInput from '../../components/EstimateInput.vue';
import { estimateMinutesHint, validEstimateInput } from '../../utils/assignmentEstimate';

const props = defineProps<{
  /** 仅显示可编辑的课表网格，不展示规划结果。 */
  scheduleOnly?: boolean;
}>();
const week = usePlanningWeek();
const { table } = week;
const plan = ref<Plan>();
const tab = ref<'work' | 'course'>('work');
const showAttention = ref(false);
const selected = ref<GridCell>();
const task = ref<PlanTask>();
const scope = ref('WEEKLY');
const notice = ref('');
const minutes = ref('');
const personalMinutes = ref('');
const moveDate = ref('');
const moveSlot = ref(0);
const weekNumber = ref('');
const courseName = ref('');
const correcting = ref(false);
const { busy, act } = useAction();
const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
const slotNames = planningSlotNames;
const states: TimeUse[] = ['CLASS', 'WORK', 'FREE'];
const labels: Record<TimeUse, string> = { CLASS: '上课', WORK: '作业', FREE: '空闲' };
let uploading = false;
let loadedToken = '';
let pending: { hash: string; key: string } | undefined;
onLoad((options) => {
  tab.value = options?.view === 'course' ? 'course' : 'work';
  // 课表管理迁移到独立页面后，保留旧上传链接的入口。
  if (!props.scheduleOnly && options?.upload === '1') {
    uni.redirectTo({ url: '/pages-assignment/study-schedule?upload=1' });
    return;
  }
  uploading = options?.upload === '1';
});
const { loading, error, refresh } = usePage(
  async () => {
    if (loadedToken !== token()) {
      week.reset();
      plan.value = undefined;
      selected.value = undefined;
      task.value = undefined;
      showAttention.value = false;
      loadedToken = token();
    }
    await load();
    if (uploading) {
      uploading = false;
      await fromImage();
    }
  },
  true,
  { autoRefresh: () => !busy.value && !selected.value && !task.value },
);
async function load(consent = false) {
  await week.refresh();
  if (props.scheduleOnly) return;
  const preview = consent ? null : await getPlanningPreview();
  plan.value = preview || await rebuildPlanning(consent);
}
const days = computed(() => table.value?.cells.slice(0, 7).map((cell) => cell.date) || []);
const workCount = computed(
  () => table.value?.cells.filter((cell) => cell.state === 'WORK' && !cell.needsReview).length || 0,
);
const placements = computed(() => (plan.value ? planningPlacements(plan.value) : []));
const agenda = computed(() =>
  plan.value ? planningAgenda(plan.value.asOf, placements.value) : [],
);
const scheduledIds = computed(
  () =>
    new Set(agenda.value.flatMap((day) => day.items.map((item) => String(item.task.assignmentId)))),
);
const scheduledMinutes = computed(() =>
  agenda.value.reduce((total, day) => total + day.minutes, 0),
);
const attention = computed(() => {
  if (!plan.value) return [];
  return plan.value.tasks.flatMap((item) => {
    const conflicts = plan.value!.conflicts?.filter(
      (conflict) => String(conflict.assignmentId) === String(item.assignmentId),
    );
    const reasons = [
      item.unplannedReason,
      item.needsAdjustment ? '先前的安排已过去，请更新进度或重新安排。' : '',
      ...(conflicts?.map((conflict) => conflict.reason) || []),
    ].filter(Boolean);
    if (!reasons.length && !scheduledIds.value.has(String(item.assignmentId))) {
      reasons.push('当前安排不在未来十四天内，请确认进度或重新安排。');
    }
    const reason = [...new Set(reasons)].join('；');
    return reason ? [{ task: item, reason }] : [];
  });
});
const highRisks = computed(() => {
  if (!plan.value) return [];
  const tasks = new Map(plan.value.tasks.map((item) => [String(item.assignmentId), item]));
  const attentionIds = new Set(attention.value.map(({ task }) => String(task.assignmentId)));
  return plan.value.risks
    .filter((risk) => risk.level === 'HIGH')
    .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt))
    .map((risk) => {
      const id = String(risk.assignmentId);
      const scheduled = scheduledIds.value.has(id);
      const needsAttention = attentionIds.has(id);
      return {
        risk,
        task: tasks.get(id),
        status: !scheduled ? '待安排' : needsAttention ? '待调整' : '已安排',
      };
    });
});
const taskPlacements = computed(() =>
  placements.value.filter(
    (item) => String(item.task.assignmentId) === String(task.value?.assignmentId),
  ),
);
const taskAttentionReason = computed(
  () =>
    attention.value.find(
      (item) => String(item.task.assignmentId) === String(task.value?.assignmentId),
    )?.reason,
);
const timetableNeedsReview = computed(
  () => table.value?.needsWeek || table.value?.cells.some((cell) => cell.needsReview),
);
function taskStatus(item: PlanTask) {
  if (item.needsAdjustment) return '待调整';
  if (item.progress === 'STARTED') return '进行中';
  if (item.fixed) return '已固定';
  return '';
}
function openSchedule(tab: 'work' | 'course') {
  // PageFrame 的 tab 参数用于主导航，课表页用 view 区分子页面。
  go('/pages-assignment/study-schedule?view=' + tab);
}
const cellTasks = computed(() => {
  if (!selected.value) return [];
  const ids = new Set(
    plan.value?.blocks
      .filter(
        (block) =>
          dateKey(block.start) === selected.value!.date && block.slot === selected.value!.slot,
      )
      .map((block) => String(block.assignmentId)),
  );
  return plan.value?.tasks.filter((item) => ids.has(String(item.assignmentId))) || [];
});
function open(cell: GridCell) {
  selected.value = cell;
  scope.value = 'WEEKLY';
  correcting.value = false;
  courseName.value = cell.courses.join('、');
}
/** 相同操作重试复用幂等键；版本冲突后丢弃旧选择并重新读取计划。 */
async function mutate(path: string, method: 'PUT' | 'POST', body: unknown) {
  const hash = JSON.stringify([path, body]);
  if (pending?.hash !== hash) pending = { hash, key: idempotencyKey() };
  try {
    const result = await request(path, method, body, pending.key);
    pending = undefined;
    return result;
  } catch (error) {
    if (error instanceof ApiError && error.code.endsWith('CONFLICT')) {
      pending = undefined;
      selected.value = undefined;
      task.value = undefined;
      await load();
    }
    throw error;
  }
}
async function setState(state: TimeUse) {
  const current = selected.value;
  if (!current || !table.value) return;
  await act(async () => {
    await mutate('/planning/grid', 'PUT', {
      expectedVersion: table.value!.version,
      date: current.date,
      weekday: current.weekday,
      slot: current.slot,
      state,
      scope: scope.value,
    });
    await load();
    selected.value = table.value!.cells.find(
      (item) => item.date === current.date && item.slot === current.slot,
    );
    notice.value = '时间用途已保存，作业安排已更新';
    uni.$emit('business-refresh');
  });
}
async function changeWeek(direction: number) {
  if (!table.value || busy.value) return;
  await act(() => week.shift(direction));
}
async function fromImage() {
  await act(async () => {
    const path = await pickImageAsDataUrl('ask');
    if (!(await confirm('课表图片将交由识别服务处理，识别后自动保存课表和作业时间表。', '上传课程表')))
      return;
    const uploaded = await uploadImage(path);
    const result = await post<{ planningImport?: { needsReview: boolean; needsWeek: boolean } }>(
      '/ai/course-extractions',
      { consent: true, imageId: uploaded.imageId },
    );
    await load(true);
    tab.value = 'work';
    notice.value = result.planningImport?.needsWeek
      ? '课表已保存，请补充当前教学周'
      : result.planningImport?.needsReview
        ? '已自动保存，标有待核对的格子需要补充'
        : '已自动保存，无课时段已设为作业';
    uni.$emit('business-refresh');
  });
}
async function setWeek() {
  await act(async () => {
    await mutate('/planning/grid', 'PUT', {
      expectedVersion: table.value!.version,
      currentWeek: Number(weekNumber.value),
    });
    await load();
    uni.$emit('business-refresh');
  });
}
async function correctCourse() {
  const current = selected.value;
  if (!current) return;
  await act(async () => {
    await mutate('/planning/grid', 'PUT', {
      expectedVersion: table.value!.version,
      weekday: current.weekday,
      slot: current.slot,
      courseName: courseName.value,
    });
    await load();
    selected.value = table.value!.cells.find(
      (item) => item.date === current.date && item.slot === current.slot,
    );
    correcting.value = false;
  });
}
function openTask(item: PlanTask) {
  task.value = item;
  minutes.value = String(item.allocatedMinutes || item.estimate.minutes);
  personalMinutes.value = String(item.personalEstimateMinutes ?? '');
  moveDate.value = dateKey(Date.now() + 86400000);
}
async function savePersonalEstimate() {
  const item = task.value;
  if (!item) return;
  if (!validEstimateInput(personalMinutes.value)) {
    uni.showToast({ title: estimateMinutesHint, icon: 'none' });
    return;
  }
  await act(async () => {
    await put('/planning/estimates/' + item.assignmentId, {
      expectedVersion: item.version,
      minutes: Number(personalMinutes.value),
    });
    task.value = undefined;
    await load();
    uni.$emit('business-refresh');
  });
}
async function taskAction(action: string) {
  const item = task.value;
  if (!item) return;
  await act(async () => {
    plan.value = (await mutate('/planning/tasks/' + item.assignmentId, 'POST', {
      expectedPlanVersion: plan.value?.planVersion,
      action,
      minutes: Number(minutes.value),
      date: moveDate.value,
      slot: moveSlot.value,
    })) as Plan;
    task.value = undefined;
    await load();
    uni.$emit('business-refresh');
  });
}
async function estimate() {
  if (!(await confirm('允许使用作业标题与说明估计耗时吗？', 'AI 估时'))) return;
  await act(() => load(true));
}
</script>

<template>
  <LoadState :loading="loading" :error="error" @retry="refresh" />
  <!-- 规划结果、风险及未来安排 -->
  <template v-if="plan && !scheduleOnly">
    <view class="card plan-overview">
      <view class="spread wrap">
        <text class="h2">未来 14 天作业安排</text>
        <button class="upload" :disabled="busy" @click="estimate">更新 AI 估时</button>
      </view>
      <text class="caption plan-range">
        {{ agenda[0]?.dateLabel }} — {{ agenda[13]?.dateLabel }} · 今天起十四天
      </text>
      <text class="caption plan-total">
        已安排 {{ scheduledIds.size }} 项作业 · 共 {{ scheduledMinutes }} 分钟
      </text>
      <view class="schedule-links">
        <button class="schedule-link" @click="openSchedule('work')">
          作业时间表
          <text>›</text>
        </button>
        <button class="schedule-link" @click="openSchedule('course')">
          课程表
          <text>›</text>
        </button>
      </view>
      <button v-if="timetableNeedsReview" class="review-link" @click="openSchedule('course')">
        课表有信息待核对，点击补充 ›
      </button>
    </view>
    <view v-if="highRisks.length" class="card risk-overview">
      <view class="spread wrap">
        <text class="h2">作业风险提醒</text>
        <text class="caption">{{ highRisks.length }} 项作业需要关注</text>
      </view>
      <button
        v-for="{ risk, task: riskTask, status } in highRisks"
        :key="String(risk.assignmentId)"
        class="agenda-task"
        :disabled="busy"
        @click="riskTask ? openTask(riskTask) : go('/pages/assignment/detail?id=' + risk.assignmentId)"
      >
        <view class="slot-heading">
          <text class="task-title">{{ risk.title }}</text>
          <text class="tag risk-status" :class="status === '已安排' ? 'blue' : 'orange'">
            {{ status }}
          </text>
        </view>
        <text class="caption">{{ deadlineLabel(risk.dueAt, plan.asOf) }} 截止</text>
        <text class="caption">{{ risk.explanation }}</text>
        <text class="link">{{ riskTask ? '查看并调整 ›' : '查看作业详情 ›' }}</text>
      </button>
    </view>
    <view v-if="attention.length" class="card attention-card">
      <button
        class="attention-toggle"
        :aria-expanded="showAttention"
        @click="showAttention = !showAttention"
      >
        <text>有 {{ attention.length }} 项作业待安排 / 待调整</text>
        <text class="attention-link">{{ showAttention ? '收起' : '查看 ›' }}</text>
      </button>
      <template v-if="showAttention">
        <text v-if="plan.shortfallMinutes" class="caption">
          尚有 {{ plan.shortfallMinutes }} 分钟未排入计划，可增加作业时段。
        </text>
        <button
          v-for="item in attention"
          :key="String(item.task.assignmentId)"
          class="agenda-task attention-task"
          :disabled="busy"
          @click="openTask(item.task)"
        >
          <text class="task-title">{{ item.task.title }}</text>
          <text class="caption">{{ deadlineLabel(item.task.dueAt, plan.asOf) }} 截止</text>
          <text v-if="estimateStatus(item.task)" class="caption">{{ estimateStatus(item.task) }}</text>
          <text class="attention-reason">{{ item.reason }}</text>
          <text class="link">查看并调整 ›</text>
        </button>
        <button class="upload" @click="openSchedule('work')">调整作业时间 ›</button>
      </template>
    </view>
    <view v-if="!plan.tasks.length" class="card plan-empty">
      <text class="h2">暂无待安排的作业</text>
      <text class="caption">添加作业后，将自动生成未来十四天的安排。</text>
      <button class="btn secondary" @click="go('/pages-assignment/editor')">添加作业</button>
    </view>
    <view
      v-for="(day, index) in agenda"
      :key="day.date"
      class="card agenda-day"
      :class="{ 'agenda-today': index === 0 }"
    >
      <view class="day-header">
        <view class="day-heading">
          <text class="day-title">{{ day.label }}</text>
          <text class="caption">{{ day.dateLabel }}</text>
        </view>
        <text v-if="day.items.length" class="caption day-total">
          {{ day.taskCount }} 项 · {{ day.minutes }} 分钟
        </text>
      </view>
      <text v-if="!day.items.length" class="caption day-empty">当天暂无安排</text>
      <button
        v-for="item in day.items"
        :key="item.key"
        class="agenda-task"
        :disabled="busy"
        @click="openTask(item.task)"
      >
        <view class="slot-heading">
          <text class="slot-label">{{ item.slotLabel }}</text>
          <text class="slot-minutes">{{ Math.round(item.minutes) }} 分钟</text>
        </view>
        <text class="task-title">{{ item.task.title }}</text>
        <text class="caption">{{ deadlineLabel(item.task.dueAt, plan.asOf) }} 截止</text>
        <text v-if="estimateStatus(item.task)" class="caption">{{ estimateStatus(item.task) }}</text>
        <view v-if="taskStatus(item.task) || item.task.compressed" class="task-badges">
          <text
            v-if="taskStatus(item.task)"
            class="tag"
            :class="item.task.needsAdjustment ? 'orange' : 'blue'"
          >
            {{ taskStatus(item.task) }}
          </text>
          <text v-if="item.task.compressed" class="tag orange">
            赶工 · 原估时 {{ item.task.estimate.minutes }} 分钟
          </text>
        </view>
        <text
          v-if="plan.changedAssignmentIds?.map(String).includes(String(item.task.assignmentId))"
          class="caption"
        >
          安排已更新
        </text>
      </button>
    </view>
  </template>
  <!-- 每周课表与作业时间网格 -->
  <view v-if="table && scheduleOnly" class="board">
    <view class="board-toolbar">
      <text class="h2">我的一周</text>
      <button class="upload" :disabled="busy" @click="fromImage">上传课表</button>
    </view>
    <view class="board-tabs">
      <button :class="{ active: tab === 'work' }" @click="tab = 'work'">作业时间表</button>
      <button :class="{ active: tab === 'course' }" @click="tab = 'course'">课程表</button>
    </view>
    <view class="week-picker">
      <button :disabled="busy" aria-label="上一周" @click="changeWeek(-1)">‹</button>
      <text>{{ days[0]?.slice(5) }} — {{ days[6]?.slice(5) }}</text>
      <button :disabled="busy" aria-label="下一周" @click="changeWeek(1)">›</button>
    </view>
    <view class="legend">
      <text>
        <text class="dot CLASS" />
        上课
      </text>
      <text>
        <text class="dot WORK" />
        作业
      </text>
      <text>
        <text class="dot FREE" />
        空闲
      </text>
    </view>
    <PlanningWeekGrid :cells="table.cells" :tab="tab" :busy="busy" @select="open" />
    <view class="board-note" role="status">
      {{ notice || '点击格子调整用途，修改后自动保存。' }}
    </view>
    <view v-if="table.needsWeek" class="week-input">
      <text>有特殊周次的课程，请补充当前教学周</text>
      <input v-model="weekNumber" type="number" placeholder="第几周" />
      <button :disabled="busy" @click="setWeek">保存</button>
    </view>
    <view class="board-summary">
      <text>本周 {{ workCount }} 段作业时间</text>
      <text>每段 45 分钟 × 2</text>
    </view>
  </view>
  <button v-if="table && scheduleOnly" class="btn secondary" @click="go('/pages-assignment/plan')">
    查看未来十四天作业安排
  </button>
  <!-- 时间格编辑 -->
  <view v-if="selected" class="modal-shade" @click="!busy && (selected = undefined)">
    <view class="sheet" @click.stop>
      <view class="spread">
        <text class="h2">周{{ weekdays[selected.weekday - 1] }} · {{ selected.label }}</text>
        <button class="upload" :disabled="busy" @click="selected = undefined">关闭</button>
      </view>
      <text class="caption">课表课程 · {{ selected.courses.join('、') || '无课' }}</text>
      <view v-if="selected.needsReview" class="note">
        识别信息待核对。可修正课程或直接确认本格用途。
      </view>
      <view v-if="selected.conflict" class="note">
        此格保留了你设置的作业用途，请核对与新课表的冲突。
      </view>
      <view class="scope">
        <text>应用范围</text>
        <picker
          :range="['每周沿用', '仅本周']"
          @change="scope = Number($event.detail.value) ? 'ONCE' : 'WEEKLY'"
        >
          <text class="link">{{ scope === 'ONCE' ? '仅本周' : '每周沿用' }} ▾</text>
        </picker>
      </view>
      <view class="use-options">
        <button
          v-for="state in states"
          :key="state"
          :class="[state, { chosen: selected.state === state }]"
          :disabled="busy"
          @click="setState(state)"
        >
          {{ selected.state === state ? '✓ ' : '' }}{{ labels[state] }}
        </button>
      </view>
      <view class="scope">
        <text>学习单元一</text>
        <text>{{ selected.state === 'WORK' ? '45 分钟' : '本段不安排作业' }}</text>
      </view>
      <view class="scope">
        <text>学习单元二</text>
        <text>{{ selected.state === 'WORK' ? '45 分钟' : '本段不安排作业' }}</text>
      </view>
      <view
        v-for="item in cellTasks"
        :key="String(item.assignmentId)"
        class="task-row"
        @click="openTask(item)"
      >
        {{ item.title }} ›
      </view>
      <button class="upload" :disabled="busy" @click="correcting = !correcting">修正课程</button>
      <view v-if="correcting" class="course-edit">
        <input v-model="courseName" maxlength="100" placeholder="课程名称，留空表示无课" />
        <button :disabled="busy" @click="correctCourse">保存</button>
        <text class="caption">修正该星期的课次，每周沿用</text>
      </view>
    </view>
  </view>
  <view v-if="task" class="modal-shade task-modal" @click="!busy && (task = undefined)">
    <view class="sheet" @click.stop>
      <view class="spread">
        <text class="h2">{{ task.title }}</text>
        <button class="upload" :disabled="busy" @click="task = undefined">关闭</button>
      </view>
      <text class="caption">{{ task.estimate.explanation }}</text>
      <text v-if="estimateStatus(task)" class="caption">{{ estimateStatus(task) }}</text>
      <text class="caption">
        预计 {{ task.estimate.minutes }} 分钟 · 分配 {{ task.allocatedMinutes ?? 0 }} 分钟
      </text>
      <text v-for="item in taskPlacements" :key="item.key" class="caption placement-line">
        {{ item.date.slice(5) }} {{ item.slotLabel }} · {{ Math.round(item.minutes) }} 分钟
      </text>
      <view v-if="taskAttentionReason" class="note orange">
        {{ taskAttentionReason }}
      </view>
      <text v-if="task.compressed" class="caption">当前为赶工安排，原估时已保留。</text>
      <view class="task-actions">
        <button class="btn primary" :disabled="busy" @click="taskAction('COMPLETE')">已完成</button>
        <button class="btn secondary" :disabled="busy" @click="taskAction('START')">
          开始学习
        </button>
        <button class="btn secondary" :disabled="busy" @click="taskAction('NOT_STARTED')">
          尚未开始，重排
        </button>
        <button
          class="btn secondary"
          :disabled="busy"
          @click="taskAction(task.fixed ? 'UNFIX' : 'FIX')"
        >
          {{ task.fixed ? '解除固定' : '固定当前安排' }}
        </button>
      </view>
      <EstimateInput v-model="personalMinutes" personal :disabled="busy" />
      <button class="upload" :disabled="busy" @click="savePersonalEstimate">保存个人估时</button>
      <view class="remaining">
        <input v-model="minutes" type="number" placeholder="还需多少分钟" />
        <button class="upload" :disabled="busy" @click="taskAction('REMAINING')">
          按剩余时间重排
        </button>
      </view>
      <view class="move">
        <picker mode="date" :value="moveDate" @change="moveDate = String($event.detail.value)">
          <text class="link">{{ moveDate }}</text>
        </picker>
        <picker :range="slotNames" @change="moveSlot = Number($event.detail.value)">
          <text class="link">{{ slotNames[moveSlot] }} ▾</text>
        </picker>
        <button class="upload" :disabled="busy" @click="taskAction('MOVE')">移动并固定</button>
      </view>
      <button class="upload" @click="go('/pages/assignment/detail?id=' + task.assignmentId)">
        查看作业详情
      </button>
    </view>
  </view>
</template>

<style scoped>
.plan-overview {
  padding-bottom: 12px;
}
.risk-overview {
  padding-bottom: 4px;
  background: #fff7ec;
  border-color: #f4dfbf;
}
.risk-overview .agenda-task {
  border-top-color: #f2e5d9;
}
.risk-status {
  flex-shrink: 0;
}
.plan-range,
.plan-total,
.placement-line {
  display: block;
}
.plan-total {
  margin-top: 2px;
}
.schedule-links {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 12px;
}
.schedule-link,
.review-link,
.attention-toggle,
.agenda-task {
  margin: 0;
  width: 100%;
  border: 0;
  line-height: 1.6;
  text-align: left;
  white-space: normal;
}
.schedule-link::after,
.review-link::after,
.attention-toggle::after,
.agenda-task::after {
  border: 0;
}
.schedule-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 44px;
  padding: 10px 12px;
  background: #edf4ff;
  color: #2466d2;
  border-radius: 10px;
  font-size: 14px;
}
.review-link {
  min-height: 44px;
  padding: 10px 0 0;
  background: transparent;
  color: #a9681e;
  font-size: 13px;
}
.attention-card {
  background: #fff7ec;
  border-color: #f4dfbf;
  padding: 6px 16px;
}
.attention-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 44px;
  padding: 6px 0;
  background: transparent;
  color: #8f551b;
  font-size: 14px;
}
.attention-link {
  flex-shrink: 0;
  font-size: 13px;
}
.attention-reason {
  color: #8f551b;
  font-size: 13px;
}
.plan-empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}
.plan-empty .btn {
  margin: 4px 0 0;
}
.agenda-day {
  padding: 14px 16px 4px;
}
.agenda-today {
  border-color: #abcdf9;
}
.day-header,
.day-heading,
.slot-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.day-heading {
  justify-content: flex-start;
  flex-wrap: wrap;
}
.day-title {
  font-size: 16px;
  font-weight: 700;
  color: #17284c;
}
.agenda-today .day-title {
  color: #2466d2;
}
.day-total {
  flex-shrink: 0;
  font-size: 12px;
}
.day-empty {
  display: block;
  padding: 8px 0 10px;
}
.agenda-task {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 5px;
  background: transparent;
  color: #17284c;
  border-radius: 0;
  border-top: 1px solid #e6edf8;
  padding: 13px 0;
  margin-top: 10px;
  font-size: 16px;
  overflow-wrap: anywhere;
}
.agenda-task + .agenda-task {
  margin-top: 0;
}
.slot-label,
.slot-minutes {
  font-size: 13px;
  color: #3b6a9e;
}
.slot-minutes {
  flex-shrink: 0;
}
.task-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}
.board {
  background: white;
  padding: 16px 10px;
  border-radius: 20px;
  margin-bottom: 16px;
}
.board-toolbar,
.board-summary,
.scope,
.week-picker,
.remaining,
.move {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.upload {
  color: #2466d2;
  background: transparent;
  border: 0;
  font-size: 14px;
  padding: 8px 0;
  min-height: 44px;
  margin: 0;
  line-height: 1.5;
}
.upload::after,
.board-tabs button::after,
.week-picker button::after {
  border: 0;
}
.board-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 4px;
  background: #e9f2ff;
  border-radius: 12px;
  margin: 12px 0;
}
.board-tabs button {
  color: #61758e;
  background: transparent;
  border: 0;
  border-radius: 9px;
  padding: 8px 0;
  font-size: 15px;
  line-height: 1.5;
}
.board-tabs button.active {
  background: white;
  color: #1a3150;
  font-weight: 600;
}
.week-picker {
  font-size: 15px;
}
.week-picker button {
  background: transparent;
  color: #2466d2;
  width: 44px;
  border: 0;
}
.legend {
  display: flex;
  gap: 16px;
  color: #61758e;
  font-size: 13px;
  margin: 8px 0 12px;
}
.legend > text {
  display: flex;
  align-items: center;
  gap: 5px;
}
.dot {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 4px;
}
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
.board-note {
  font-size: 13px;
  color: #61758e;
  margin: 12px 0;
}
.board-summary {
  border-top: 1px solid #dbe6f3;
  padding-top: 12px;
  flex-wrap: wrap;
  font-size: 13px;
}
.board-summary > text:first-child {
  color: #156640;
}
.board-summary > text:last-child {
  color: #61758e;
}
.task-row {
  display: flex;
  flex-direction: column;
  border-top: 1px solid #e6edf8;
  padding: 12px 0;
  gap: 4px;
}
.task-title {
  font-weight: 600;
  flex: 1;
}
/* 规划编辑弹层及遮罩需要覆盖页头、底部导航和悬浮按钮。 */
.modal-shade {
  position: fixed;
  inset: 0;
  background: #10243b66;
  z-index: 100;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}
/* 作业操作弹层位于其他规划弹层之上。 */
.task-modal {
  z-index: 110;
}
.task-modal .caption {
  display: block;
}
.sheet {
  background: white;
  border-radius: 22px 22px 0 0;
  width: 100%;
  max-height: 85vh;
  overflow-y: auto;
  padding: 18px 18px calc(18px + env(safe-area-inset-bottom));
}
.scope {
  padding: 10px 0;
  font-size: 14px;
}
.use-options,
.task-actions {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin: 12px 0;
}
.use-options button {
  padding: 12px 4px;
  border: 2px solid transparent;
  border-radius: 10px;
  font-size: 15px;
}
.use-options button.chosen {
  border-color: currentColor;
}
.task-actions {
  grid-template-columns: 1fr 1fr;
}
.task-actions button {
  font-size: 14px;
}
.remaining,
.move {
  padding: 10px 0;
  flex-wrap: wrap;
  font-size: 14px;
}
.remaining input,
.course-edit input,
.week-input input {
  background: #f1f6ff;
  height: 44px;
  box-sizing: border-box;
  padding: 9px;
  border-radius: 8px;
  flex: 1;
  min-width: 80px;
}
.course-edit,
.week-input {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
  font-size: 14px;
}
</style>
