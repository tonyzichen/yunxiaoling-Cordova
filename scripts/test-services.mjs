import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const frontendDir = resolve(root, 'frontend');
const tmpDir = resolve(frontendDir, '.tmp-unit-tests');
const bundleFile = resolve(tmpDir, 'services-bundle.mjs');
const esbuildBin = resolve(frontendDir, 'node_modules/.bin/esbuild');

// 把 TypeScript 本地服务与 SQLite 层打成一个 Node ESM 测试包（排除 uni 全局依赖）
mkdirSync(tmpDir, { recursive: true });
execFileSync(
  esbuildBin,
  [
    resolve(frontendDir, 'src/services/router.ts'),
    '--bundle',
    '--platform=node',
    '--format=esm',
    '--packages=external',
    '--outfile=' + bundleFile,
  ],
  { stdio: 'inherit', cwd: frontendDir },
);

const { dispatchLocalRequest } = await import(pathToFileURL(bundleFile).href);

// 提供最小 uni stub 供服务内调用
globalThis.uni = {
  $emit() {},
  $on() {},
  getStorageSync() { return undefined; },
  setStorageSync() {},
  removeStorageSync() {},
};

test('1. 一键演示登录初始化 SQLite 数据表与预置课程/作业', async () => {
  const login = await dispatchLocalRequest('/auth/demo-login', 'POST', '');
  assert.ok(login.accessToken.startsWith('local:'));
  assert.equal(login.user.nickname, '云小铃体验同学');

  const dash = await dispatchLocalRequest('/dashboard', 'GET', login.accessToken);
  assert.ok(dash.pendingCount >= 4, '演示账号应包含至少 4 项未完成作业');
  assert.ok(dash.nearDeadlineCount >= 1, '演示账号应包含一天内临近截止作业');
  assert.ok(dash.dueSoonCount >= 2, '演示账号应包含三天内截止作业');

  const courses = await dispatchLocalRequest('/courses', 'GET', login.accessToken);
  assert.ok(courses.total >= 4, '演示账号应包含 4 门预置课程');
});

test('2. 本地账号注册、登录、课程 CRUD、作业创建/完成/撤销完成全链路', async () => {
  const uname = 'stu_' + Date.now();
  const reg = await dispatchLocalRequest('/auth/register', 'POST', '', {
    username: uname,
    password: 'pass1234',
    nickname: '测试同学',
    withDemoData: false,
  });
  assert.equal(reg.user.nickname, '测试同学');

  const relogin = await dispatchLocalRequest('/auth/login', 'POST', '', {
    username: uname,
    password: 'pass1234',
  });
  assert.equal(relogin.user.id, reg.user.id);

  // 错误密码被拒绝
  await assert.rejects(
    () => dispatchLocalRequest('/auth/login', 'POST', '', { username: uname, password: 'wrong' }),
    (err) => err.code === 'AUTH_FAILED',
  );

  // 创建课程
  const course = await dispatchLocalRequest('/courses', 'POST', reg.accessToken, {
    name: '软件工程实践',
    teacherName: '赵老师',
    defaultSubmissionMethod: 'RAIN_CLASSROOM',
  });
  assert.equal(course.name, '软件工程实践');

  // 新增作业
  const dueAt = new Date(Date.now() + 20 * 3600_000).toISOString();
  const created = await dispatchLocalRequest('/assignments', 'POST', reg.accessToken, {
    courseId: course.id,
    title: '迭代一需求规格说明书',
    description: '提交 PDF 至雨课堂',
    dueAt,
    submissionMethod: 'RAIN_CLASSROOM',
    estimatedMinutes: 90,
  });
  assert.equal(created.resultType, 'SAVED');
  assert.equal(created.isNearDeadline, true);

  // 标记完成 -> 待办减少
  const completed = await dispatchLocalRequest(
    `/assignments/${created.id}/complete`,
    'POST',
    reg.accessToken,
  );
  assert.equal(completed.completionStatus, 'COMPLETED');
  assert.equal(completed.isPending, false);

  // 撤销完成 -> 恢复待办
  const reopened = await dispatchLocalRequest(
    `/assignments/${created.id}/reopen`,
    'POST',
    reg.accessToken,
  );
  assert.equal(reopened.completionStatus, 'NOT_COMPLETED');
  assert.equal(reopened.isPending, true);

  // 作业更新历史记录存在
  const changes = await dispatchLocalRequest(
    `/assignments/${created.id}/changes`,
    'GET',
    reg.accessToken,
  );
  assert.ok(changes.total >= 1);
});

test('3. 本地智能作业规划与周课表网格修改', async () => {
  const login = await dispatchLocalRequest('/auth/demo-login', 'POST', '');
  const grid = await dispatchLocalRequest('/planning/grid', 'GET', login.accessToken);
  assert.equal(grid.cells.length, 42, '周网格应包含 7天 × 6时段 = 42 格');

  const plan = await dispatchLocalRequest('/ai/planning/plan', 'POST', login.accessToken, {
    consent: true,
  });
  assert.equal(plan.algorithm, 'LOCAL_EDF_V1');
  assert.ok(plan.tasks.length >= 4);
  assert.ok(plan.blocks.length >= 1, '应为未完成作业分配具体学习时间块');
});

test('4. AI 配置严格要求用户填写 API Key（无本地假引擎）', async () => {
  const login = await dispatchLocalRequest('/auth/demo-login', 'POST', '');

  // 未填写 API Key 时必须返回 AI_NOT_CONFIGURED
  await assert.rejects(
    () =>
      dispatchLocalRequest('/ai/assistant', 'POST', login.accessToken, {
        action: 'MESSAGE',
        text: '明天有哪些作业？',
      }),
    (err) => err.code === 'AI_NOT_CONFIGURED',
  );

  // 明文 http:// 接口地址应被拒绝（N4）
  await assert.rejects(
    () =>
      dispatchLocalRequest('/settings/ai', 'PUT', login.accessToken, {
        provider: 'custom',
        baseUrl: 'http://192.168.1.10:11434/v1',
        apiKey: 'sk-local',
        chatModel: 'qwen2.5',
      }),
    (err) => err.code === 'INVALID_INPUT',
  );

  // 保存 DeepSeek（无视觉模型）后，图片识别应明确报错 AI_VISION_UNSUPPORTED
  const dsSaved = await dispatchLocalRequest('/settings/ai', 'PUT', login.accessToken, {
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-deepseek-test',
    chatModel: 'deepseek-chat',
    visionModel: '',
  });
  assert.equal(dsSaved.visionModel, '');
  await assert.rejects(
    () =>
      dispatchLocalRequest('/ai/assignment-extractions', 'POST', login.accessToken, {
        mode: 'IMAGE',
        imageId: 'img_dummy',
        consent: true,
      }),
    (err) => err.code === 'AI_VISION_UNSUPPORTED' || err.code === 'IMAGE_NOT_FOUND',
  );

  // 保存 AI 配置到 SQLite 后应正确持久化读取（含本地混淆还原）
  const saved = await dispatchLocalRequest('/settings/ai', 'PUT', login.accessToken, {
    provider: 'dashscope',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKey: 'sk-unit-test-key',
    chatModel: 'qwen-plus',
    visionModel: 'qwen-vl-plus',
  });
  assert.equal(saved.configured, true);
  assert.equal(saved.chatModel, 'qwen-plus');

  const reloaded = await dispatchLocalRequest('/settings/ai', 'GET', login.accessToken);
  assert.equal(reloaded.apiKey, 'sk-unit-test-key');
  assert.equal(reloaded.visionModel, 'qwen-vl-plus');
});

test.after(() => {
  if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true, force: true });
});
