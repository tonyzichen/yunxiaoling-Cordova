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

// ---- 通用测试辅助 ----
let accountSeq = 0;

/** 注册一个带唯一用户名的本地账号，避免用例之间数据互相污染。 */
async function freshAccount(withDemoData = true) {
  const username = `ut${Date.now().toString(36)}${(accountSeq++).toString(36)}`;
  const reg = await dispatchLocalRequest('/auth/register', 'POST', '', {
    username,
    password: 'pass1234',
    nickname: '自动化测试用户',
    withDemoData,
  });
  return { ...reg, username };
}

/** 断言请求以指定业务错误码拒绝。 */
async function expectCode(fn, code) {
  await assert.rejects(
    fn,
    (err) => {
      assert.equal(err.code, code, `期望错误码 ${code}，实际为 ${err?.code}: ${err?.message}`);
      return true;
    },
  );
}

/** 在指定课程下创建一个未来 20 小时截止的作业。 */
function makeAssignment(token, courseId, overrides = {}) {
  return dispatchLocalRequest('/assignments', 'POST', token, {
    courseId,
    title: '单元测试作业',
    description: '由本地单元测试创建的作业',
    dueAt: new Date(Date.now() + 20 * 3600_000).toISOString(),
    submissionMethod: 'OTHER',
    estimatedMinutes: 60,
    ...overrides,
  });
}

// ==================== 认证与账号（1-13）====================

test('1. 一键演示登录初始化 SQLite 数据表与预置课程/作业', async () => {
  const login = await dispatchLocalRequest('/auth/demo-login', 'POST', '');
  assert.ok(login.accessToken.startsWith('local:'));
  assert.equal(login.user.nickname, '云小铃体验同学');
  assert.equal(login.user.isDemo, true);

  const dash = await dispatchLocalRequest('/dashboard', 'GET', login.accessToken);
  assert.ok(dash.pendingCount >= 4, '演示账号应包含至少 4 项未完成作业');
  assert.ok(dash.nearDeadlineCount >= 1, '演示账号应包含一天内临近截止作业');
  assert.ok(dash.dueSoonCount >= 2, '演示账号应包含三天内截止作业');

  const courses = await dispatchLocalRequest('/courses', 'GET', login.accessToken);
  assert.ok(courses.total >= 4, '演示账号应包含 4 门预置课程');
});

test('2. 本地账号注册、登录、课程 CRUD、作业创建/完成/撤销完成全链路', async () => {
  const acc = await freshAccount(false);
  assert.equal(acc.user.nickname, '自动化测试用户');

  const relogin = await dispatchLocalRequest('/auth/login', 'POST', '', {
    username: acc.username,
    password: 'pass1234',
  });
  assert.equal(relogin.user.id, acc.user.id);

  await expectCode(
    () => dispatchLocalRequest('/auth/login', 'POST', '', { username: acc.username, password: 'wrong' }),
    'AUTH_FAILED',
  );

  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, {
    name: '软件工程实践',
    teacherName: '赵老师',
    defaultSubmissionMethod: 'RAIN_CLASSROOM',
  });
  assert.equal(course.name, '软件工程实践');

  const created = await makeAssignment(acc.accessToken, course.id, {
    title: '迭代一需求规格说明书',
    estimatedMinutes: 90,
  });
  assert.equal(created.resultType, 'SAVED');
  assert.equal(created.isNearDeadline, true);

  const completed = await dispatchLocalRequest(
    `/assignments/${created.id}/complete`,
    'POST',
    acc.accessToken,
  );
  assert.equal(completed.completionStatus, 'COMPLETED');
  assert.equal(completed.isPending, false);

  const reopened = await dispatchLocalRequest(
    `/assignments/${created.id}/reopen`,
    'POST',
    acc.accessToken,
  );
  assert.equal(reopened.completionStatus, 'NOT_COMPLETED');
  assert.equal(reopened.isPending, true);

  const changes = await dispatchLocalRequest(
    `/assignments/${created.id}/changes`,
    'GET',
    acc.accessToken,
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
  const acc = await freshAccount(false);

  await expectCode(
    () =>
      dispatchLocalRequest('/ai/assistant', 'POST', acc.accessToken, {
        action: 'MESSAGE',
        text: '明天有哪些作业？',
      }),
    'AI_NOT_CONFIGURED',
  );

  await expectCode(
    () =>
      dispatchLocalRequest('/settings/ai', 'PUT', acc.accessToken, {
        provider: 'custom',
        baseUrl: 'http://192.168.1.10:11434/v1',
        apiKey: 'sk-local',
        chatModel: 'qwen2.5',
      }),
    'INVALID_INPUT',
  );

  const dsSaved = await dispatchLocalRequest('/settings/ai', 'PUT', acc.accessToken, {
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-deepseek-test',
    chatModel: 'deepseek-chat',
    visionModel: '',
  });
  assert.equal(dsSaved.visionModel, '');
  // 无视觉模型时，实现可能先校验图片是否存在，再校验视觉能力
  await assert.rejects(
    () =>
      dispatchLocalRequest('/ai/assignment-extractions', 'POST', acc.accessToken, {
        mode: 'IMAGE',
        imageId: 'img_dummy',
        consent: true,
      }),
    (err) =>
      err.code === 'AI_VISION_UNSUPPORTED' || err.code === 'IMAGE_NOT_FOUND',
  );

  const saved = await dispatchLocalRequest('/settings/ai', 'PUT', acc.accessToken, {
    provider: 'dashscope',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKey: 'sk-unit-test-key',
    chatModel: 'qwen-plus',
    visionModel: 'qwen-vl-plus',
  });
  assert.equal(saved.configured, true);
  assert.equal(saved.chatModel, 'qwen-plus');

  const reloaded = await dispatchLocalRequest('/settings/ai', 'GET', acc.accessToken);
  assert.equal(reloaded.apiKey, 'sk-unit-test-key');
  assert.equal(reloaded.visionModel, 'qwen-vl-plus');
});

test('5. 使用错误密码登录被拒绝并返回 AUTH_FAILED', async () => {
  const acc = await freshAccount(false);
  await expectCode(
    () => dispatchLocalRequest('/auth/login', 'POST', '', { username: acc.username, password: 'nope' }),
    'AUTH_FAILED',
  );
});

test('6. 登录不存在的账号被拒绝并返回 AUTH_FAILED', async () => {
  await expectCode(
    () => dispatchLocalRequest('/auth/login', 'POST', '', { username: 'not_exist_user_xyz', password: 'pass1234' }),
    'AUTH_FAILED',
  );
});

test('7. 重复注册同名账号被拒绝并返回 DUPLICATE_USER', async () => {
  const acc = await freshAccount(false);
  await expectCode(
    () => dispatchLocalRequest('/auth/register', 'POST', '', {
      username: acc.username, password: 'pass1234', withDemoData: false,
    }),
    'DUPLICATE_USER',
  );
});

test('8. 注册账号长度小于 2 位被拒绝并返回 INVALID_INPUT', async () => {
  await expectCode(
    () => dispatchLocalRequest('/auth/register', 'POST', '', { username: 'x', password: 'pass1234' }),
    'INVALID_INPUT',
  );
});

test('9. 注册密码小于 4 位被拒绝并返回 INVALID_INPUT', async () => {
  await expectCode(
    () => dispatchLocalRequest('/auth/register', 'POST', '', { username: 'valid_user', password: 'abc' }),
    'INVALID_INPUT',
  );
});

test('10. 登录账号为空被拒绝并返回 INVALID_INPUT', async () => {
  await expectCode(
    () => dispatchLocalRequest('/auth/login', 'POST', '', { username: '', password: 'pass1234' }),
    'INVALID_INPUT',
  );
});

test('11. 登录密码为空被拒绝并返回 INVALID_INPUT', async () => {
  await expectCode(
    () => dispatchLocalRequest('/auth/login', 'POST', '', { username: 'someone', password: '' }),
    'INVALID_INPUT',
  );
});

test('12. /auth/me 返回当前登录用户的资料', async () => {
  const acc = await freshAccount(false);
  const me = await dispatchLocalRequest('/auth/me', 'GET', acc.accessToken);
  assert.equal(me.id, acc.user.id);
  assert.equal(me.username, acc.username);
  assert.equal(me.nickname, '自动化测试用户');
});

test('13. 空访问令牌访问受保护接口被拒绝并返回 UNAUTHENTICATED', async () => {
  await expectCode(() => dispatchLocalRequest('/dashboard', 'GET', ''), 'UNAUTHENTICATED');
});

test('14. 修改昵称后可读取到新昵称', async () => {
  const acc = await freshAccount(false);
  const updated = await dispatchLocalRequest('/profile', 'PUT', acc.accessToken, {
    nickname: '  新昵称  ',
  });
  assert.equal(updated.nickname, '新昵称');
});

test('15. 昵称设置为空被拒绝并返回 INVALID_INPUT', async () => {
  const acc = await freshAccount(false);
  await expectCode(
    () => dispatchLocalRequest('/profile', 'PUT', acc.accessToken, { nickname: '   ' }),
    'INVALID_INPUT',
  );
});

test('16. 退出登录接口返回 ok:true', async () => {
  const acc = await freshAccount(false);
  const result = await dispatchLocalRequest('/auth/logout', 'POST', acc.accessToken);
  assert.deepEqual(result, { ok: true });
});

test('17. 账号注销预览接口返回空的转移列表', async () => {
  const acc = await freshAccount(false);
  const preview = await dispatchLocalRequest('/profile/account-deletion-preview', 'GET', acc.accessToken);
  assert.deepEqual(preview, { transferRequired: [] });
});

test('18. 删除本地账号后该账号令牌失效', async () => {
  const acc = await freshAccount(false);
  const result = await dispatchLocalRequest('/profile/account', 'DELETE', acc.accessToken);
  assert.deepEqual(result, { deleted: true });
  await expectCode(() => dispatchLocalRequest('/auth/me', 'GET', acc.accessToken), 'UNAUTHENTICATED');
});

test('19. 重置演示数据接口返回 ok:true 且课程仍在', async () => {
  const acc = await freshAccount(true);
  const before = await dispatchLocalRequest('/courses', 'GET', acc.accessToken);
  assert.ok(before.total >= 4);
  const result = await dispatchLocalRequest('/profile/reset-demo', 'POST', acc.accessToken);
  assert.deepEqual(result, { ok: true });
  const after = await dispatchLocalRequest('/courses', 'GET', acc.accessToken);
  assert.ok(after.total >= 4);
});

// ==================== 首页统计（20-21）====================

test('20. 演示账号首页统计包含待办、三天内与一天内数量', async () => {
  const login = await dispatchLocalRequest('/auth/demo-login', 'POST', '');
  const dash = await dispatchLocalRequest('/dashboard', 'GET', login.accessToken);
  assert.ok(dash.pendingCount >= 4);
  assert.ok(dash.dueSoonCount >= 2);
  assert.ok(dash.nearDeadlineCount >= 1);
  assert.ok(Array.isArray(dash.pendingAssignments));
  assert.ok(dash.pendingAssignments.length <= 5);
  assert.ok(typeof dash.asOf === 'string');
});

test('21. 无演示数据新账号首页统计全部为 0', async () => {
  const acc = await freshAccount(false);
  const dash = await dispatchLocalRequest('/dashboard', 'GET', acc.accessToken);
  assert.equal(dash.pendingCount, 0);
  assert.equal(dash.dueSoonCount, 0);
  assert.equal(dash.nearDeadlineCount, 0);
  assert.equal(dash.pendingAssignments.length, 0);
});

// ==================== 课程管理（22-34）====================

test('22. 创建课程成功并返回课程名称与教师', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, {
    name: '编译原理', teacherName: '李老师', description: 'LR 分析实验',
    defaultSubmissionMethod: 'PAPER',
  });
  assert.equal(course.name, '编译原理');
  assert.equal(course.teacherName, '李老师');
  assert.equal(course.status, 'ACTIVE');
  assert.equal(course.version, 1);
});

test('23. 课程名称为空创建失败并返回 INVALID_INPUT', async () => {
  const acc = await freshAccount(false);
  await expectCode(
    () => dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '   ' }),
    'INVALID_INPUT',
  );
});

test('24. 课程列表分页 pageSize=2 时只返回 2 条', async () => {
  const acc = await freshAccount(true);
  const page1 = await dispatchLocalRequest('/courses?page=1&pageSize=2', 'GET', acc.accessToken);
  const page2 = await dispatchLocalRequest('/courses?page=2&pageSize=2', 'GET', acc.accessToken);
  assert.equal(page1.items.length, 2);
  assert.equal(page1.pageSize, 2);
  assert.equal(page1.total, page2.total);
  assert.notEqual(page1.items[0].id, page2.items[0]?.id);
});

test('25. 按 status=ARCHIVED 过滤课程仅返回归档课程', async () => {
  const acc = await freshAccount(true);
  const active = await dispatchLocalRequest('/courses?status=ACTIVE', 'GET', acc.accessToken);
  const course = active.items[0];
  await dispatchLocalRequest(`/courses/${course.id}/archive`, 'POST', acc.accessToken);
  const archived = await dispatchLocalRequest('/courses?status=ARCHIVED', 'GET', acc.accessToken);
  assert.ok(archived.total >= 1);
  assert.ok(archived.items.every((c) => c.status === 'ARCHIVED'));
});

test('26. 按课程 ID 读取课程详情', async () => {
  const acc = await freshAccount(false);
  const created = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '操作系统' });
  const course = await dispatchLocalRequest(`/courses/${created.id}`, 'GET', acc.accessToken);
  assert.equal(course.id, created.id);
  assert.equal(course.name, '操作系统');
});

test('27. 读取不存在的课程返回 NOT_FOUND', async () => {
  const acc = await freshAccount(false);
  await expectCode(
    () => dispatchLocalRequest('/courses/c_not_exist', 'GET', acc.accessToken),
    'NOT_FOUND',
  );
});

test('28. 更新课程名称后可读取到新名称且版本递增', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '旧名称' });
  const updated = await dispatchLocalRequest(`/courses/${course.id}`, 'PUT', acc.accessToken, {
    name: '新名称', teacherName: '王老师', expectedVersion: course.version,
  });
  assert.equal(updated.name, '新名称');
  assert.equal(updated.teacherName, '王老师');
  assert.equal(updated.version, course.version + 1);
});

test('29. 课程版本号不匹配更新失败并返回 VERSION_CONFLICT', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '并发控制' });
  await expectCode(
    () => dispatchLocalRequest(`/courses/${course.id}`, 'PUT', acc.accessToken, {
      name: '错误版本', expectedVersion: course.version + 99,
    }),
    'VERSION_CONFLICT',
  );
});

test('30. 归档课程后状态为 ARCHIVED 且作业操作只读', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '可归档课程' });
  const archived = await dispatchLocalRequest(`/courses/${course.id}/archive`, 'POST', acc.accessToken);
  assert.equal(archived.status, 'ARCHIVED');
  assert.equal(archived.assignmentAction, 'READ_ONLY');
  assert.equal(archived.permissions.canCreate, false);
  assert.equal(archived.permissions.canRestore, true);
});

test('31. 恢复归档课程后状态回到 ACTIVE', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '可恢复课程' });
  await dispatchLocalRequest(`/courses/${course.id}/archive`, 'POST', acc.accessToken);
  const restored = await dispatchLocalRequest(`/courses/${course.id}/restore`, 'POST', acc.accessToken);
  assert.equal(restored.status, 'ACTIVE');
  assert.equal(restored.permissions.canCreate, true);
});

test('32. 删除课程后返回 deleted:true 且详情不可再读取', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '待删除课程' });
  const result = await dispatchLocalRequest(`/courses/${course.id}`, 'DELETE', acc.accessToken);
  assert.deepEqual(result, { deleted: true });
  await expectCode(
    () => dispatchLocalRequest(`/courses/${course.id}`, 'GET', acc.accessToken),
    'NOT_FOUND',
  );
});

test('33. 批量导入课程时同名课程被跳过', async () => {
  const acc = await freshAccount(false);
  await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '高等数学' });
  const result = await dispatchLocalRequest('/courses/import', 'POST', acc.accessToken, {
    courses: [
      { name: '高等数学' },
      { name: '线性代数', teacherName: '陈老师' },
      { name: '   ' },
    ],
  });
  assert.equal(result.createdCount, 1);
  assert.equal(result.skippedCount, 2);
  assert.equal(result.created[0].name, '线性代数');
  assert.ok(result.skipped.some((s) => s.reason.includes('同名')));
});

test('34. 批量导入课程设置 allowDuplicate 后同名课程也被创建', async () => {
  const acc = await freshAccount(false);
  await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '同一门课' });
  const result = await dispatchLocalRequest('/courses/import', 'POST', acc.accessToken, {
    courses: [{ name: '同一门课', allowDuplicate: true }],
  });
  assert.equal(result.createdCount, 1);
  assert.equal(result.skippedCount, 0);
  const list = await dispatchLocalRequest('/courses', 'GET', acc.accessToken);
  assert.equal(list.total, 2);
});

// ==================== 作业管理（35-46）====================

test('35. 创建作业成功返回 SAVED 并携带课程信息', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '计算机网络' });
  const task = await makeAssignment(acc.accessToken, course.id, { title: '抓包实验' });
  assert.equal(task.resultType, 'SAVED');
  assert.equal(task.title, '抓包实验');
  assert.equal(task.courseName, '计算机网络');
  assert.equal(task.completionStatus, 'NOT_COMPLETED');
  assert.equal(task.isPending, true);
});

test('36. 创建作业未提供课程 ID 返回 INVALID_INPUT', async () => {
  const acc = await freshAccount(false);
  await expectCode(
    () => makeAssignment(acc.accessToken, ''),
    'INVALID_INPUT',
  );
});

test('37. 创建作业标题为空返回 INVALID_INPUT', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '标题校验课程' });
  await expectCode(
    () => makeAssignment(acc.accessToken, course.id, { title: '   ' }),
    'INVALID_INPUT',
  );
});

test('38. 创建作业截止时间非法返回 INVALID_INPUT', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '截止校验课程' });
  await expectCode(
    () => makeAssignment(acc.accessToken, course.id, { dueAt: 'not-a-date' }),
    'INVALID_INPUT',
  );
});

test('39. 在已归档课程下创建作业返回 COURSE_ARCHIVED', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '归档校验课程' });
  await dispatchLocalRequest(`/courses/${course.id}/archive`, 'POST', acc.accessToken);
  await expectCode(
    () => makeAssignment(acc.accessToken, course.id),
    'COURSE_ARCHIVED',
  );
});

test('40. 按作业 ID 读取作业详情', async () => {
  const acc = await freshAccount(true);
  const dash = await dispatchLocalRequest('/dashboard', 'GET', acc.accessToken);
  const target = dash.pendingAssignments[0];
  const task = await dispatchLocalRequest(`/assignments/${target.id}`, 'GET', acc.accessToken);
  assert.equal(task.id, target.id);
  assert.ok(task.title);
  assert.equal(task.completionStatus, 'NOT_COMPLETED');
});

test('41. 读取不存在的作业返回 NOT_FOUND', async () => {
  const acc = await freshAccount(false);
  await expectCode(
    () => dispatchLocalRequest('/assignments/a_not_exist', 'GET', acc.accessToken),
    'NOT_FOUND',
  );
});

test('42. 按 NOT_COMPLETED 过滤仅返回未完成作业', async () => {
  const acc = await freshAccount(true);
  const result = await dispatchLocalRequest('/assignments?status=NOT_COMPLETED', 'GET', acc.accessToken);
  assert.ok(result.items.length >= 4);
  assert.ok(result.items.every((t) => t.isPending === true));
});

test('43. 按 COMPLETED 过滤仅返回已完成作业', async () => {
  const acc = await freshAccount(true);
  const result = await dispatchLocalRequest('/assignments?status=COMPLETED', 'GET', acc.accessToken);
  assert.ok(result.total >= 1);
  assert.ok(result.items.every((t) => t.completionStatus === 'COMPLETED'));
});

test('44. view=HISTORY 过滤仅返回已截止或归档作业', async () => {
  const acc = await freshAccount(true);
  const result = await dispatchLocalRequest('/assignments?view=HISTORY', 'GET', acc.accessToken);
  assert.ok(result.total >= 1);
  assert.ok(result.items.every((t) => t.isExpired || t.isArchived));
});

test('45. 按 courseId 过滤仅返回该课程作业', async () => {
  const acc = await freshAccount(true);
  const courses = await dispatchLocalRequest('/courses', 'GET', acc.accessToken);
  const courseId = courses.items[0].id;
  const result = await dispatchLocalRequest(`/assignments?courseId=${courseId}`, 'GET', acc.accessToken);
  assert.ok(result.total >= 1);
  assert.ok(result.items.every((t) => t.courseId === courseId));
});

test('46. 更新作业后返回 UPDATED 且估时生效', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '更新课程' });
  const task = await makeAssignment(acc.accessToken, course.id);
  const updated = await dispatchLocalRequest(`/assignments/${task.id}`, 'PUT', acc.accessToken, {
    title: '更新后的作业', estimatedMinutes: 75, expectedVersion: task.version,
  });
  assert.equal(updated.resultType, 'UPDATED');
  assert.equal(updated.title, '更新后的作业');
  assert.equal(updated.estimatedMinutes, 75);
  assert.equal(updated.version, task.version + 1);
});

test('47. 作业版本号不匹配更新失败并返回 VERSION_CONFLICT', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '版本课程' });
  const task = await makeAssignment(acc.accessToken, course.id);
  await expectCode(
    () => dispatchLocalRequest(`/assignments/${task.id}`, 'PUT', acc.accessToken, {
      title: '错误版本', expectedVersion: task.version + 99,
    }),
    'VERSION_CONFLICT',
  );
});

test('48. 删除作业后返回 deleted:true 且变更记录一并清除', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '删除课程' });
  const task = await makeAssignment(acc.accessToken, course.id);
  const result = await dispatchLocalRequest(`/assignments/${task.id}`, 'DELETE', acc.accessToken);
  assert.deepEqual(result, { deleted: true });
  const changes = await dispatchLocalRequest(`/assignments/${task.id}/changes`, 'GET', acc.accessToken);
  assert.equal(changes.total, 0);
});

test('49. 标记作业完成后状态为 COMPLETED 且不再计入待办', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '完成课程' });
  const task = await makeAssignment(acc.accessToken, course.id);
  const before = await dispatchLocalRequest('/dashboard', 'GET', acc.accessToken);
  const completed = await dispatchLocalRequest(`/assignments/${task.id}/complete`, 'POST', acc.accessToken);
  assert.equal(completed.completionStatus, 'COMPLETED');
  assert.equal(completed.isPending, false);
  assert.ok(completed.completedAt);
  const after = await dispatchLocalRequest('/dashboard', 'GET', acc.accessToken);
  assert.equal(after.pendingCount, before.pendingCount - 1);
});

test('50. 撤销完成后作业状态回到 NOT_COMPLETED', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '撤销课程' });
  const task = await makeAssignment(acc.accessToken, course.id);
  await dispatchLocalRequest(`/assignments/${task.id}/complete`, 'POST', acc.accessToken);
  const reopened = await dispatchLocalRequest(`/assignments/${task.id}/reopen`, 'POST', acc.accessToken);
  assert.equal(reopened.completionStatus, 'NOT_COMPLETED');
  assert.equal(reopened.isPending, true);
  assert.equal(reopened.completedAt, null);
});

test('51. 作业变更记录包含创建与更新记录', async () => {
  const acc = await freshAccount(false);
  const course = await dispatchLocalRequest('/courses', 'POST', acc.accessToken, { name: '记录课程' });
  const task = await makeAssignment(acc.accessToken, course.id);
  await dispatchLocalRequest(`/assignments/${task.id}`, 'PUT', acc.accessToken, { title: '改标题' });
  const changes = await dispatchLocalRequest(`/assignments/${task.id}/changes`, 'GET', acc.accessToken);
  assert.ok(changes.total >= 2);
  assert.ok(changes.items.some((c) => c.summary.includes('创建')));
  assert.ok(changes.items.some((c) => c.summary.includes('更新')));
});

test('52. 未来七天日程接口返回时间范围内的作业', async () => {
  const login = await dispatchLocalRequest('/auth/demo-login', 'POST', '');
  const agenda = await dispatchLocalRequest('/assignments/agenda', 'GET', login.accessToken);
  assert.ok(agenda.assignmentCount >= 2);
  assert.equal(agenda.assignmentCount, agenda.items.length);
  assert.ok(typeof agenda.from === 'string' && typeof agenda.to === 'string');
  assert.ok(agenda.items.every((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.date)));
});

test('53. 日历月视图按月份前缀过滤作业', async () => {
  const login = await dispatchLocalRequest('/auth/demo-login', 'POST', '');
  const month = new Date().toISOString().slice(0, 7);
  const calendar = await dispatchLocalRequest(`/assignments/calendar?month=${month}`, 'GET', login.accessToken);
  assert.equal(calendar.from, `${month}-01`);
  assert.ok(calendar.items.every((t) => t.date.startsWith(month)));
  assert.equal(calendar.assignmentCount, calendar.items.length);
});

// ==================== 提醒与通知（54-60）====================

test('54. 新账号默认提醒设置为每天 180 分钟提前', async () => {
  const acc = await freshAccount(false);
  const settings = await dispatchLocalRequest('/settings/reminders', 'GET', acc.accessToken);
  assert.equal(settings.onsiteEnabled, true);
  assert.equal(settings.nativePushEnabled, true);
  assert.equal(settings.vibrateEnabled, true);
  assert.deepEqual(settings.offsetMinutes, [180]);
  assert.equal(settings.timezone, 'Asia/Shanghai');
});

test('55. 保存提醒设置后可读取到新的提醒偏移', async () => {
  const acc = await freshAccount(false);
  const saved = await dispatchLocalRequest('/settings/reminders', 'PUT', acc.accessToken, {
    offsetMinutes: [1440, 30], vibrateEnabled: false,
  });
  assert.deepEqual(saved.offsetMinutes, [1440, 30]);
  assert.equal(saved.vibrateEnabled, false);
  const reloaded = await dispatchLocalRequest('/settings/reminders', 'GET', acc.accessToken);
  assert.deepEqual(reloaded.offsetMinutes, [1440, 30]);
});

test('56. 演示账号消息中心包含预置通知', async () => {
  const acc = await freshAccount(true);
  const notices = await dispatchLocalRequest('/notifications', 'GET', acc.accessToken);
  assert.ok(notices.total >= 2);
  assert.ok(notices.items.some((n) => n.kind === 'REMINDER'));
  assert.ok(notices.items.some((n) => n.kind === 'DEADLINE'));
});

test('57. 消息未读数与预置通知数量一致', async () => {
  const acc = await freshAccount(true);
  const unread = await dispatchLocalRequest('/notifications/unread-count', 'GET', acc.accessToken);
  assert.equal(unread.count, 2);
});

test('58. 将单条通知标为已读后未读数减少', async () => {
  const acc = await freshAccount(true);
  const notices = await dispatchLocalRequest('/notifications', 'GET', acc.accessToken);
  const target = notices.items[0];
  const result = await dispatchLocalRequest(`/notifications/${target.id}/read`, 'POST', acc.accessToken);
  assert.deepEqual(result, { ok: true });
  const unread = await dispatchLocalRequest('/notifications/unread-count', 'GET', acc.accessToken);
  assert.equal(unread.count, 1);
});

test('59. 全部标为已读后未读数归零', async () => {
  const acc = await freshAccount(true);
  await dispatchLocalRequest('/notifications/read-all', 'POST', acc.accessToken);
  const unread = await dispatchLocalRequest('/notifications/unread-count', 'GET', acc.accessToken);
  assert.equal(unread.count, 0);
});

test('60. 按 kind=DEADLINE 过滤消息仅返回截止提醒', async () => {
  const acc = await freshAccount(true);
  const result = await dispatchLocalRequest('/notifications?kind=DEADLINE', 'GET', acc.accessToken);
  assert.ok(result.total >= 1);
  assert.ok(result.items.every((n) => n.kind === 'DEADLINE'));
});

// ==================== 规划与课表（61-66）====================

test('61. 周课表网格包含 42 格且时段标签正确', async () => {
  const acc = await freshAccount(false);
  const grid = await dispatchLocalRequest('/planning/grid', 'GET', acc.accessToken);
  assert.equal(grid.cells.length, 42);
  assert.ok(grid.weekStart);
  assert.equal(grid.cells[0].weekday, 1);
  assert.equal(grid.cells[0].slot, 0);
  assert.ok(grid.cells[0].label);
});

test('62. 网格默认后四个时段为 WORK 状态', async () => {
  const acc = await freshAccount(false);
  const grid = await dispatchLocalRequest('/planning/grid', 'GET', acc.accessToken);
  const slot4 = grid.cells.filter((c) => c.slot === 4);
  assert.equal(slot4.length, 7);
  assert.ok(slot4.every((c) => c.state === 'WORK'));
});

test('63. 更新网格单元状态为 WORK 后变为手动标记', async () => {
  const acc = await freshAccount(false);
  await dispatchLocalRequest('/planning/grid', 'PUT', acc.accessToken, {
    weekday: 1, slot: 0, state: 'WORK', scope: 'WEEKLY',
  });
  const grid = await dispatchLocalRequest('/planning/grid', 'GET', acc.accessToken);
  const cell = grid.cells.find((c) => c.weekday === 1 && c.slot === 0);
  assert.equal(cell.state, 'WORK');
  assert.equal(cell.manual, true);
});

test('64. 更新网格单元课程名后状态为 CLASS 且课程列表含该课程', async () => {
  const acc = await freshAccount(false);
  await dispatchLocalRequest('/planning/grid', 'PUT', acc.accessToken, {
    weekday: 2, slot: 1, courseName: '数据结构、计算机网络', scope: 'WEEKLY',
  });
  const grid = await dispatchLocalRequest('/planning/grid', 'GET', acc.accessToken);
  const cell = grid.cells.find((c) => c.weekday === 2 && c.slot === 1);
  assert.equal(cell.state, 'CLASS');
  assert.deepEqual(cell.courses.slice().sort(), ['数据结构', '计算机网络']);
});

test('65. 智能规划返回 EDF 算法标识与任务风险', async () => {
  const acc = await freshAccount(true);
  const plan = await dispatchLocalRequest('/ai/planning/plan', 'POST', acc.accessToken, { consent: true });
  assert.equal(plan.algorithm, 'LOCAL_EDF_V1');
  assert.equal(plan.fallback, false);
  assert.ok(plan.tasks.length >= 4);
  assert.equal(plan.risks.length, plan.tasks.length);
  assert.ok(plan.until);
});

test('66. 规划预览接口返回已生成的学习计划', async () => {
  const acc = await freshAccount(true);
  await dispatchLocalRequest('/ai/planning/plan', 'POST', acc.accessToken, { consent: true });
  const preview = await dispatchLocalRequest('/planning/preview', 'GET', acc.accessToken);
  assert.ok(preview);
  assert.equal(preview.algorithm, 'LOCAL_EDF_V1');
  assert.ok(preview.planVersion >= 2);
});

// ==================== AI 配置与助手（67-70）====================

test('67. 保存 HTTPS 的 AI 配置后 configured 为 true', async () => {
  const acc = await freshAccount(false);
  const saved = await dispatchLocalRequest('/settings/ai', 'PUT', acc.accessToken, {
    provider: 'dashscope',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/',
    apiKey: 'sk-https-demo',
    chatModel: 'qwen-plus',
    visionModel: 'qwen-vl-plus',
  });
  assert.equal(saved.configured, true);
  assert.equal(saved.baseUrl, 'https://dashscope.aliyuncs.com/compatible-mode/v1');
  const reloaded = await dispatchLocalRequest('/settings/ai', 'GET', acc.accessToken);
  assert.equal(reloaded.apiKey, 'sk-https-demo');
});

test('68. 保存 AI 配置使用 http 地址返回 INVALID_INPUT', async () => {
  const acc = await freshAccount(false);
  await expectCode(
    () => dispatchLocalRequest('/settings/ai', 'PUT', acc.accessToken, {
      baseUrl: 'http://insecure.example.com/v1', apiKey: 'sk-x', chatModel: 'm',
    }),
    'INVALID_INPUT',
  );
});

test('69. 连通性测试未提供 API Key 返回 AI_NOT_CONFIGURED', async () => {
  const acc = await freshAccount(false);
  await expectCode(
    () => dispatchLocalRequest('/settings/ai/test', 'POST', acc.accessToken, {
      baseUrl: 'https://api.deepseek.com/v1', apiKey: '', chatModel: 'deepseek-chat',
    }),
    'AI_NOT_CONFIGURED',
  );
});

test('70. 连通性测试使用 http 地址返回 INVALID_INPUT', async () => {
  const acc = await freshAccount(false);
  await expectCode(
    () => dispatchLocalRequest('/settings/ai/test', 'POST', acc.accessToken, {
      baseUrl: 'http://api.example.com/v1', apiKey: 'sk-x', chatModel: 'm',
    }),
    'INVALID_INPUT',
  );
});

test.after(() => {
  if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true, force: true });
});
