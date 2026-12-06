<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow, onHide, onUnload } from '@dcloudio/uni-app';
import { post, uploadImage, idempotencyKey, ApiError } from '../api/client';
import type {
  Course,
  CourseImportCandidate,
  CourseImportExtraction,
  CourseImportResult,
} from '../api/types';
import { go, requireLogin } from '../composables/usePage';
import PageFrame from '../components/PageFrame.vue';
import RobotBanner from '../components/RobotBanner.vue';
import UiNote from '../components/UiNote.vue';
import ConsentCheckbox from '../components/ConsentCheckbox.vue';
import { pickImageAsDataUrl } from '../native/camera';

type MatchStatus = CourseImportCandidate['matchStatus'];
type EditableCourse = CourseImportCandidate & {
  selected: boolean;
  allowDuplicate: boolean;
  editing: boolean;
};

const path = ref(''),
  busy = ref(false),
  choosing = ref(false),
  error = ref(''),
  traceId = ref(''),
  candidates = ref<EditableCourse[]>([]),
  existing = ref<Pick<Course, 'id' | 'name' | 'teacherName' | 'status'>[]>([]),
  result = ref<CourseImportResult>();
const scheduleSaved = ref(false);
let lastPayload = '',
  requestKey = '';
let active = true,
  disposed = false;

onShow(() => {
  active = true;
});
onHide(() => (active = false));
onUnload(() => {
  active = false;
  disposed = true;
});

const selectedCount = computed(() => candidates.value.filter((course) => course.selected).length);
const labels: Record<MatchStatus, string> = {
  NEW: '可导入',
  EXISTING: '已有同名课程',
  ARCHIVED: '已有归档课程',
  POSSIBLE: '疑似重复',
  INCOMPLETE: '名称待补全',
  REVIEW: '待核对',
};
function courseKey(value?: string | null) {
  const text = value || '';
  return (typeof text.normalize === 'function' ? text.normalize('NFKC') : text)
    .replace(/[\s\u00a0\u3000]+/g, '')
    .toLowerCase();
}
// 老师未识别时按同一课程处理，避免漏掉潜在重复项。
function sameTeacher(a?: string | null, b?: string | null) {
  const left = courseKey(a),
    right = courseKey(b);
  return !left || !right || left === right;
}
/** 根据课程名称、教师和现有课程状态确定导入前的核对级别。 */
function matchStatus(course: EditableCourse): MatchStatus {
  const name = course.name.trim();
  if (!name || name.includes('…') || name.includes('...') || course.incompleteName)
    return 'INCOMPLETE';
  let archived = false,
    possible = false;
  for (const item of existing.value) {
    if (courseKey(item.name) !== courseKey(name)) continue;
    if (!sameTeacher(item.teacherName, course.teacherName)) possible = true;
    else if (item.status === 'ACTIVE') return 'EXISTING';
    else archived = true;
  }
  if (archived) return 'ARCHIVED';
  if (possible) return 'POSSIBLE';
  return course.needsReview ? 'REVIEW' : 'NEW';
}
function onIdentityChange(course: EditableCourse, nameChanged: boolean) {
  if (nameChanged) {
    course.incompleteName = false;
    course.needsReview = false;
  }
  course.selected = false;
  course.allowDuplicate = false;
}
function toggle(course: EditableCourse, selected: boolean) {
  if (busy.value) return;
  if (!selected) {
    course.selected = false;
    course.allowDuplicate = false;
    return;
  }
  const status = matchStatus(course);
  if (status === 'INCOMPLETE') {
    course.editing = true;
    uni.showToast({ title: '请先补全课程名称', icon: 'none' });
    return;
  }
  const repeated = candidates.value.find(
    (other) =>
      other !== course &&
      other.selected &&
      courseKey(other.name) === courseKey(course.name) &&
      sameTeacher(other.teacherName, course.teacherName),
  );
  if (repeated) {
    const combine = (first?: string | null, second?: string | null) =>
      [
        ...new Set(
          [...(first || '').split('\n'), ...(second || '').split('\n')]
            .map((line) => line.trim())
            .filter(Boolean),
        ),
      ].join('\n');
    const description = combine(repeated.description, course.description);
    if (description.length > 4000) {
      uni.showModal({
        title: '课程说明过长',
        content: '请先精简两条课程说明，再合并导入。',
        showCancel: false,
      });
      return;
    }
    repeated.description = description;
    repeated.sourceText = combine(repeated.sourceText, course.sourceText);
    if (!repeated.teacherName) repeated.teacherName = course.teacherName;
    candidates.value.splice(candidates.value.indexOf(course), 1);
    uni.showToast({ title: '已合并同名课程', icon: 'none' });
    return;
  }
  course.selected = true;
  course.allowDuplicate =
    status === 'EXISTING' || status === 'ARCHIVED' || status === 'POSSIBLE' || status === 'REVIEW';
}
async function choose() {
  if (busy.value || choosing.value) return;
  choosing.value = true;
  try {
    const selected = await pickImageAsDataUrl('ask');
    if (disposed) return;
    path.value = selected;
    candidates.value = [];
    result.value = undefined;
    error.value = '';
    traceId.value = '';
  } catch (e) {
    if (!active || disposed) return;
    uni.showToast({
      title: e instanceof Error ? e.message : '未选择截图，可稍后重试',
      icon: 'none',
    });
  } finally {
    choosing.value = false;
  }
}
function preview() {
  if (path.value) uni.previewImage({ urls: [path.value] });
}
async function recognize() {
  if (busy.value) return;
  if (!path.value) {
    uni.showToast({
      title: '请先选择课程表截图',
      icon: 'none',
    });
    return;
  }
  if (!requireLogin()) return;
  try {
    busy.value = true;
    error.value = '';
    traceId.value = '';
    const uploaded = await uploadImage(path.value);
    const response = await post<CourseImportExtraction>('/ai/course-extractions', {
      imageId: uploaded.imageId,
      consent: true,
    });
    scheduleSaved.value = !!response.planningImport?.saved;
    if (scheduleSaved.value) uni.$emit('business-refresh');
    existing.value = response.existingCourses;
    candidates.value = response.courses.map((course) => ({
      ...course,
      selected: course.matchStatus === 'NEW',
      allowDuplicate: false,
      editing: course.matchStatus === 'INCOMPLETE',
    }));
    lastPayload = '';
    requestKey = '';
  } catch (e) {
    error.value = e instanceof Error ? e.message : '识别未完成，请重试';
    traceId.value = e instanceof ApiError ? e.traceId || '' : '';
  } finally {
    busy.value = false;
  }
}
function selectAll() {
  if (busy.value) return;
  for (const course of candidates.value) {
    if (matchStatus(course) === 'NEW' && !course.selected) toggle(course, true);
  }
}
async function save() {
  if (busy.value || !selectedCount.value || !requireLogin()) return;
  const courses = candidates.value
    .filter((course) => course.selected)
    .map((course) => ({
      name: course.name.trim(),
      teacherName: course.teacherName?.trim() || null,
      description: course.description?.trim() || null,
      allowDuplicate:
        course.allowDuplicate ||
        candidates.value.some(
          (other) =>
            other !== course &&
            other.selected &&
            courseKey(other.name) === courseKey(course.name) &&
            !sameTeacher(other.teacherName, course.teacherName),
        ),
    }));
  const payload = { courses };
  // 相同导入内容的重试复用幂等键，修改选择后生成新键。
  const signature = JSON.stringify(payload);
  if (signature !== lastPayload) {
    requestKey = idempotencyKey();
    lastPayload = signature;
  }
  busy.value = true;
  error.value = '';
  traceId.value = '';
  try {
    result.value = await post<CourseImportResult>('/courses/import', payload, requestKey);
  } catch (e) {
    error.value = e instanceof Error ? e.message : '导入未完成，请重试';
    traceId.value = e instanceof ApiError ? e.traceId || '' : '';
  } finally {
    busy.value = false;
  }
}
function reset() {
  if (busy.value) return;
  candidates.value = [];
  result.value = undefined;
  path.value = '';
  error.value = '';
  traceId.value = '';
}
</script>

<template>
  <PageFrame demo-description="可以选图预览，识别需登录" title="课表导入">
    <view v-if="scheduleSaved" class="card">
      <text>课表和作业时间表已自动保存</text>
      <button class="btn secondary" @click="go('/pages-assignment/study-schedule')">查看并修改时间表</button>
    </view>
    <!-- 导入结果 -->
    <template v-if="result">
      <view class="state">
        <view class="state-icon blue"><wd-icon name="check-circle" size="34px" /></view>
        <view class="h1">课程导入完成</view>
        <view class="muted">
          已导入 {{ result.createdCount }} 门，跳过 {{ result.skippedCount }} 门。
        </view>
      </view>
      <view v-if="result.skipped.length" class="card">
        <view class="h2">未导入的课程</view>
        <view v-for="(course, index) in result.skipped" :key="index" class="row">
          <text class="row-label">{{ course.name }}</text>
          <text class="row-value">{{ course.reason }}</text>
        </view>
      </view>
      <button class="btn primary" @click="go('/pages/course/list')">查看我的课程</button>
      <button class="btn secondary" @click="reset">继续导入</button>
    </template>
    <template v-else-if="candidates.length">
      <!-- 核对和选择识别出的课程 -->
      <RobotBanner title="核对课程信息" description="确认课程名称后，选择需要导入的课程。" />
      <UiNote>识别结果仅供参考。名称不完整时请先补全；已有课程不会自动覆盖。</UiNote>
      <view class="card image-preview" @click="preview">
        <image :src="path" mode="aspectFit" />
        <view class="link">查看课程表原图 ›</view>
      </view>
      <view class="section">
        <text class="h2">识别到 {{ candidates.length }} 门课程</text>
        <text class="link" @click="selectAll">全选可导入</text>
      </view>
      <view v-for="(course, index) in candidates" :key="index" class="card">
        <view class="review-heading">
          <ConsentCheckbox
            :model-value="course.selected"
            @update:model-value="toggle(course, $event)"
          >
            <text class="bold">{{ course.name || '待补充课程名称' }}</text>
          </ConsentCheckbox>
          <text class="tag" :class="matchStatus(course) === 'NEW' ? 'blue' : 'orange'">
            {{ labels[matchStatus(course)] }}
          </text>
        </view>
        <view v-if="course.teacherName" class="caption">授课老师：{{ course.teacherName }}</view>
        <view v-if="course.description && !course.editing" class="caption course-description">
          {{ course.description }}
        </view>
        <view v-if="course.sourceText" class="caption course-source">
          图中内容：{{ course.sourceText }}
        </view>
        <view class="edit-link" @click="course.editing = !course.editing">
          {{ course.editing ? '收起编辑' : '编辑课程信息' }} ›
        </view>
        <template v-if="course.editing">
          <view class="field">
            <view class="field-label">
              课程名称
              <text class="required">*</text>
            </view>
            <view class="input">
              <input
                v-model="course.name"
                :disabled="busy"
                :maxlength="100"
                placeholder="请输入完整课程名称"
                @input="onIdentityChange(course, true)"
              />
            </view>
          </view>
          <view class="field">
            <view class="field-label">
              授课老师
              <text class="optional">选填</text>
            </view>
            <view class="input">
              <input
                v-model="course.teacherName"
                :disabled="busy"
                :maxlength="60"
                placeholder="可填写授课老师"
                @input="onIdentityChange(course, false)"
              />
            </view>
          </view>
          <view class="field">
            <view class="field-label">
              课程说明
              <text class="optional">选填</text>
            </view>
            <view class="input course-textarea">
              <textarea
                v-model="course.description"
                :disabled="busy"
                :maxlength="4000"
                auto-height
                placeholder="可记录截图中的教室和上课安排"
              />
            </view>
          </view>
        </template>
      </view>
      <view v-if="error" class="note orange">
        {{ error }}
        <text v-if="traceId">（{{ traceId }}）</text>
      </view>
      <button class="btn primary" :disabled="busy || !selectedCount" :loading="busy" @click="save">
        {{ busy ? '正在导入…' : '确认导入 ' + selectedCount + ' 门课程' }}
      </button>
      <button class="btn secondary" :disabled="busy" @click="reset">重新选择截图</button>
      <view class="action-caption">导入后课程默认仅自己使用，可在课程详情中修改。</view>
    </template>
    <template v-else>
      <!-- 选择并识别课程表 -->
      <RobotBanner title="一张课表，导入课程" description="上传课程表截图，识别后由你核对。" />
      <view class="card">
        <view class="upload">
          <image v-if="path" :src="path" mode="aspectFit" class="upload-image" @click="preview" />
          <wd-icon v-else name="image" size="43px" color="#8fbcff" />
          <view v-if="!path" class="h2">选择课程表截图</view>
          <view v-if="!path" class="muted">请选择清晰、完整且不超过5MB的课程表截图。</view>
          <button class="btn secondary" :disabled="busy" @click="choose">
            <wd-icon name="add" size="18px" />
            {{ path ? '更换截图' : '从相册选择截图' }}
          </button>
        </view>
      </view>
      <view v-if="error" class="note orange">
        {{ error }}
        <text v-if="traceId">（{{ traceId }}）</text>
      </view>
      <button class="btn primary" :loading="busy" @click="recognize">
        {{ busy ? '正在识别，长图可能需要一些时间…' : '识别课程表' }}
      </button>
      <button class="btn secondary" :disabled="busy" @click="go('/pages-course/editor')">
        手动创建课程
      </button>
      <view class="action-caption">识别后可编辑和选择，不会自动创建课程。</view>
    </template>
  </PageFrame>
</template>

<style scoped>
.upload-image {
  width: 100%;
  height: 200px;
}
.image-preview {
  display: flex;
  align-items: center;
  gap: 14px;
}
.image-preview image {
  width: 64px;
  height: 64px;
  flex-shrink: 0;
}
.review-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.review-heading .consent-checkbox {
  flex: 1;
  min-width: 0;
}
.review-heading .tag {
  flex-shrink: 0;
}
.course-description,
.course-source {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.edit-link {
  color: #247aff;
  font-size: var(--yxl-font-secondary);
  padding: 10px 0;
}
.course-textarea {
  align-items: flex-start;
}
.course-textarea textarea {
  min-height: 70px;
}
</style>
