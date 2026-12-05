<script setup lang="ts">
import { ref, reactive } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { get, post, put, idempotencyKey, token } from '../api/client';
import type { Course, SubmissionMethod } from '../api/types';
import { methodLabels } from '../api/types';
import { usePage, useAction, requireLogin } from '../composables/usePage';
import PageFrame from '../components/PageFrame.vue';
import UiNote from '../components/UiNote.vue';
import LoadState from '../components/LoadState.vue';
const id = ref(''),
  ready = ref(false),
  canSetAllowJoin = ref(true),
  version = ref(0),
  key = idempotencyKey(),
  form = reactive({
    name: '',
    teacherName: '',
    description: '',
    defaultSubmissionMethod: 'OTHER' as SubmissionMethod | null,
    allowJoin: false,
  });
const submissionOptions = [
  { value: null, label: '不设置默认方式' },
  ...(Object.keys(methodLabels) as SubmissionMethod[]).map((value) => ({
    value,
    label: methodLabels[value],
  })),
];
onLoad((q) => (id.value = q?.id || ''));
const { busy, act } = useAction();
const { loading, error, refresh } = usePage(
  async () => {
    if (ready.value) return;
    if (id.value) {
      if (!token()) return;
      const c = await get<Course>('/courses/' + id.value);
      canSetAllowJoin.value = !!c.permissions.canSetAllowJoin;
      Object.assign(form, {
        name: c.name,
        teacherName: c.teacherName || '',
        description: c.description || '',
        defaultSubmissionMethod: c.defaultSubmissionMethod || null,
        allowJoin: c.allowJoin,
      });
      version.value = c.version;
    }
    ready.value = true;
  },
  false,
  { autoRefresh: false, refreshOnShow: false },
);
async function save() {
  if (!requireLogin()) return;
  if (!form.name.trim()) {
    uni.showToast({ title: '请输入课程名称', icon: 'none' });
    return;
  }
  await act(async () => {
    const c = id.value
      ? await put<Course>('/courses/' + id.value, { ...form, expectedVersion: version.value })
      : await post<Course>('/courses', form, key);
    uni.showToast({ title: '课程已保存', icon: 'success' });
    uni.redirectTo({ url: '/pages/course/detail?id=' + c.id });
  });
}
</script>
<template>
  <PageFrame
    :title="id ? '编辑课程' : '创建课程'"
    :account-only="!!id"
    :demo-description="id ? undefined : '可以试填，保存需登录'"
  >
    <LoadState :loading="loading" :error="error" @retry="refresh" />
    <template v-if="ready">
      <!-- 课程基本资料 -->
      <view class="card form-card">
        <view class="field">
          <view class="field-label">
            课程名称
            <text class="required">*</text>
          </view>
          <view class="input">
            <input v-model="form.name" placeholder="如：高等数学" :maxlength="100" />
          </view>
        </view>
        <view class="field">
          <view class="field-label">
            授课老师
            <text class="optional">选填</text>
          </view>
          <view class="input">
            <input v-model="form.teacherName" placeholder="填写任课老师" :maxlength="60" />
          </view>
        </view>
        <view class="field">
          <view class="field-label">
            默认提交方式
            <text class="optional">选填</text>
          </view>
          <picker
            :range="submissionOptions"
            range-key="label"
            :value="
              submissionOptions.findIndex((option) => option.value === form.defaultSubmissionMethod)
            "
            @change="
              form.defaultSubmissionMethod = submissionOptions[Number($event.detail.value)].value
            "
          >
            <view class="input">
              <text>
                {{
                  form.defaultSubmissionMethod
                    ? methodLabels[form.defaultSubmissionMethod]
                    : '不设置默认方式'
                }}
              </text>
              <wd-icon name="arrow-right" color="#a4b5cb" size="14px" />
            </view>
          </picker>
        </view>
        <view class="field">
          <view class="field-label">
            课程说明
            <text class="optional">选填</text>
          </view>
          <view class="input textarea">
            <textarea
              v-model="form.description"
              placeholder="简单介绍课程或记录学习说明"
              :maxlength="4000"
              auto-height
            />
          </view>
        </view>
      </view>
      <button class="btn primary" :loading="busy" :disabled="busy" @click="save">
        {{ id ? '保存课程' : '创建课程' }}
      </button>
    </template>
  </PageFrame>
</template>
