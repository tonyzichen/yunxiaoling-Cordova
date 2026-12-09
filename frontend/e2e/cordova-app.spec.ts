import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const screenshotDir = process.env.E2E_SCREENSHOT_DIR
  ? resolve(process.env.E2E_SCREENSHOT_DIR)
  : '';
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });

async function snap(page: Page, name: string) {
  if (!screenshotDir) return;
  await page.screenshot({ path: resolve(screenshotDir, `${name}.png`), fullPage: false });
}

/** 进入登录页并使用一键演示登录，等待首页待办加载完成。 */
async function loginDemo(page: Page) {
  await page.goto('/#/pages/auth/login');
  await expect(page.getByText('云小铃 · 移动作业助手')).toBeVisible({ timeout: 15000 });
  await page.getByText('一键演示登录（预置课程与作业）').click();
  // 首页待办依赖 sql.js 加载，放宽超时并以预置作业标题作为就绪信号
  await expect(
    page.locator('.task-title', { hasText: 'Cordova 自定义插件与 SQLite 期末项目打包' }),
  ).toBeVisible({ timeout: 30000 });
  await expect(page.getByText('待完成作业').first()).toBeVisible({ timeout: 15000 });
}

/** 登录后直接进入指定页面，并等待某段文字可见。 */
async function gotoAsMember(page: Page, url: string, waitText: string) {
  await page.goto(url);
  await expect(page.getByText(waitText).first()).toBeVisible({ timeout: 15000 });
}

/**
 * uni-app H5 的 <input> 会把 placeholder 渲染成同级文本节点而非原生 placeholder 属性，
 * 因此改用真实 input 元素的序号定位并填写（页面结构稳定，序号即字段顺序）。
 */
async function fillInput(page: Page, index: number, value: string) {
  await page.locator('input').nth(index).fill(value);
}

// ==================== 登录与账号（1-4）====================

test.describe('云小铃 Cordova 本地 SQLite 全流程验证', () => {
  test('1. 无微信假胶囊，一键演示登录后首页与 SQLite 数据正常持久化', async ({ page }) => {
    await page.goto('/#/pages/auth/login');
    await expect(page.getByText('云小铃 · 移动作业助手')).toBeVisible();
    await expect(page.locator('.capsule')).toHaveCount(0);
    await snap(page, '01-login');

    await page.getByText('一键演示登录（预置课程与作业）').click();
    const demoTask = page.locator('.task-title', {
      hasText: 'Cordova 自定义插件与 SQLite 期末项目打包',
    });
    await expect(demoTask).toBeVisible({ timeout: 30000 });
    await expect(page.getByText('待完成作业')).toBeVisible({ timeout: 15000 });
    await snap(page, '02-home');

    // 刷新页面，验证 SQLite (sql.js + IndexedDB) 持久化与会话恢复
    await page.reload();
    await expect(demoTask).toBeVisible({ timeout: 30000 });
    await expect(page.getByText('待完成作业')).toBeVisible({ timeout: 15000 });
  });

  test('2. 登录页错误密码不跳转并展示错误提示', async ({ page }) => {
    await page.goto('/#/pages/auth/login');
    await fillInput(page, 0, 'nobody_test_xyz');
    await fillInput(page, 1, 'wrong');
    await page.getByText('登录本地账号', { exact: true }).click();
    await expect(page.locator('.note.orange')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('账号不存在，请先注册或点击一键体验')).toBeVisible();
  });

  test('3. 注册页可切换并展示昵称与注册按钮', async ({ page }) => {
    await page.goto('/#/pages/auth/login');
    await page.locator('.auth-tabs').getByText('注册本地账号').click();
    await expect(page.locator('.auth-tabs .tab.active')).toHaveText('注册本地账号');
    await expect(page.getByText('昵称（选填）')).toBeVisible();
    await expect(page.getByText('注册并进入云小铃')).toBeVisible();
    await expect(page.getByText('同时初始化示例课程与作业，方便快速上手')).toBeVisible();
  });

  test('4. 登录页用户协议链接跳转到用户协议页面', async ({ page }) => {
    await page.goto('/#/pages/auth/login');
    await page.getByText('《用户协议》').click();
    await expect(page.getByText('云小铃用户协议')).toBeVisible({ timeout: 10000 });
  });

  // ==================== 首页（5-11）====================

  test('5. 首页统计区展示待办、三天内与一天内三个数字', async ({ page }) => {
    await loginDemo(page);
    await expect(page.locator('.stat-label', { hasText: '未完成' })).toBeVisible();
    await expect(page.locator('.stat-label', { hasText: '三天内' })).toBeVisible();
    await expect(page.locator('.stat-label', { hasText: '一天内' })).toBeVisible();
    await expect(page.locator('.stat-number')).toHaveCount(3);
  });

  test('6. 首页待办卡片展示课程名与状态标签', async ({ page }) => {
    await loginDemo(page);
    const card = page.locator('.task', { hasText: 'Cordova 自定义插件与 SQLite 期末项目打包' });
    await expect(card).toBeVisible();
    await expect(card.locator('.task-course')).toContainText('移动应用软件开发实训');
    await expect(card.locator('.task-status')).toHaveText('一天内');
  });

  test('7. 首页"全部作业"按钮进入作业列表页', async ({ page }) => {
    await loginDemo(page);
    await page.locator('.section-action', { hasText: '全部作业' }).click();
    await expect(page.locator('.nav-title', { hasText: '我的作业' })).toBeVisible({ timeout: 10000 });
  });

  test('8. 首页统计"未完成"进入筛选后的作业列表', async ({ page }) => {
    await loginDemo(page);
    await page.locator('.stat', { hasText: '未完成' }).click();
    await expect(page.locator('.nav-title', { hasText: '我的作业' })).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.assignment-tabs .tab.active')).toHaveText('未完成');
  });

  test('9. 首页"手动新增"快捷入口进入新增作业编辑器', async ({ page }) => {
    await loginDemo(page);
    await page.getByText('手动新增').click();
    await expect(page.locator('.nav-title', { hasText: '新增作业' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('作业名称', { exact: false }).first()).toBeVisible();
  });

  test('10. 首页"AI 帮我记作业"快捷入口进入 AI 助手', async ({ page }) => {
    await loginDemo(page);
    await page.getByText('AI 帮我记作业').click();
    await expect(page.locator('.nav-title', { hasText: 'AI助手' })).toBeVisible({ timeout: 10000 });
  });

  test('11. 首页展示最近提醒与快捷添加区块', async ({ page }) => {
    await loginDemo(page);
    await expect(page.getByText('快捷添加')).toBeVisible();
    await expect(page.getByText('最近提醒')).toBeVisible();
    await expect(page.getByText('一天内截止的作业请优先处理', { exact: false })).toBeVisible();
  });

  // ==================== 作业列表与详情（12-19）====================

  test('12. 作业列表展示全部/未完成/已完成/三天内/一天内五个筛选', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages/assignment/list', '我的作业');
    const tabs = page.locator('.assignment-tabs .tab');
    await expect(tabs).toHaveCount(5);
    await expect(tabs.nth(0)).toHaveText('全部');
    await expect(tabs.nth(4)).toHaveText('一天内');
  });

  test('13. 作业列表切换到"已完成"筛选展示已完成作业', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages/assignment/list', '我的作业');
    await page.locator('.assignment-tabs').getByText('已完成').click();
    await expect(
      page.locator('.task-title', { hasText: '第三章二叉树遍历书面作业' }),
    ).toBeVisible({ timeout: 10000 });
  });

  test('14. 作业列表日历按钮进入作业日历页', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages/assignment/list', '我的作业');
    await page.locator('.calendar-button').click();
    await expect(page.locator('.nav-title', { hasText: '作业日历' })).toBeVisible({ timeout: 10000 });
  });

  test('15. 作业详情展示原生插件按钮与本地 SQLite 持久化说明', async ({ page }) => {
    await loginDemo(page);
    await page
      .locator('.task-title', { hasText: 'Cordova 自定义插件与 SQLite 期末项目打包' })
      .click();
    await expect(page.getByText('导出到手机日历')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('分享作业信息')).toBeVisible();
    await expect(page.getByText('本地 SQLite 持久化')).toBeVisible();
    await snap(page, '03-assignment-detail');
  });

  test('16. 作业详情展示作业说明与更新记录入口', async ({ page }) => {
    await loginDemo(page);
    await page
      .locator('.task-title', { hasText: 'Cordova 自定义插件与 SQLite 期末项目打包' })
      .click();
    await expect(page.getByText('作业说明')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('作业更新记录')).toBeVisible();
    await expect(page.getByText('数据来源', { exact: false }).or(page.getByText('来源文字'))).toBeVisible();
  });

  test('17. 打开作业详情校验自定义插件按钮并完成作业', async ({ page }) => {
    await loginDemo(page);
    await page
      .locator('.task-title', { hasText: 'Cordova 自定义插件与 SQLite 期末项目打包' })
      .click();
    await expect(page.getByText('导出到手机日历')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('分享作业信息')).toBeVisible();
    await expect(page.getByText('本地 SQLite 持久化')).toBeVisible();

    await page.getByText('标记完成', { exact: true }).click();
    await expect(page.getByText('确认这项作业已办妥？')).toBeVisible();
    await page.getByText('确认完成', { exact: true }).click();
    await expect(page.getByText('这项作业已标记为完成。')).toBeVisible();
  });

  test('18. 标记完成后可撤销完成并恢复未完成按钮', async ({ page }) => {
    await loginDemo(page);
    await page
      .locator('.task-title', { hasText: 'Cordova 自定义插件与 SQLite 期末项目打包' })
      .click();
    await page.getByText('标记完成', { exact: true }).click();
    await page.getByText('确认完成', { exact: true }).click();
    await expect(page.getByText('这项作业已标记为完成。')).toBeVisible();

    await page.getByText('撤销完成', { exact: true }).click();
    await expect(page.getByText('标记完成', { exact: true })).toBeVisible({ timeout: 10000 });
  });

  test('19. 已完成作业详情直接展示撤销完成按钮', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages/assignment/list', '我的作业');
    await page.locator('.assignment-tabs').getByText('已完成').click();
    await page.locator('.task-title', { hasText: '第三章二叉树遍历书面作业' }).click();
    await expect(page.getByText('撤销完成', { exact: true })).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.tag.green', { hasText: '已完成' }).first()).toBeVisible();
  });

  // ==================== 课程（20-22）====================

  test('20. 课程列表展示预置课程与课表/导入入口', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages/course/list', '我的课程');
    await expect(
      page.locator('.h2', { hasText: '正在学习' }).first(),
    ).toBeVisible();
    await expect(page.getByText('移动应用软件开发实训').first()).toBeVisible();
    await expect(page.getByText('AI 导入课表')).toBeVisible();
    await expect(page.getByText('我的课表与作业时间表')).toBeVisible();
  });

  test('21. 课程列表切换到已归档课程视图', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages/course/list', '我的课程');
    await page.getByText('查看已归档课程').click();
    await expect(page.getByText('暂无归档课程')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('返回正在学习的课程')).toBeVisible();
  });

  test('22. 创建课程页展示表单入口', async ({ page }) => {
    await loginDemo(page);
    await page.goto('/#/pages-course/editor');
    await expect(page.locator('.nav-title', { hasText: '创建课程' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('课程名称', { exact: false }).first()).toBeVisible();
  });

  // ==================== 日历与规划（23-25、37-38）====================

  test('23. 日历页展示月份、星期与查看未来七天入口', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages/calendar/index', '作业日历');
    await expect(page.locator('.month-previous')).toBeVisible();
    await expect(page.locator('.month-next')).toBeVisible();
    await expect(page.locator('.weekday')).toHaveCount(7);
    await expect(page.getByText('查看未来七天')).toBeVisible();
  });

  test('24. 日历页点击"查看未来七天"进入未来七天页', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages/calendar/index', '作业日历');
    await page.getByText('查看未来七天').click();
    await expect(page.locator('.nav-title', { hasText: '未来七天' })).toBeVisible({ timeout: 10000 });
  });

  test('25. 日历页可切换月份', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages/calendar/index', '作业日历');
    const monthBefore = await page.locator('.month .bold').textContent();
    await page.locator('.month-next').click();
    await expect(page.locator('.month .bold')).not.toHaveText(monthBefore || '', { timeout: 10000 });
  });

  test('37. 智能规划页展示未来 14 天作业安排', async ({ page }) => {
    await loginDemo(page);
    await page.goto('/#/pages-assignment/plan');
    await expect(page.locator('.nav-title', { hasText: '智能规划' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('未来 14 天作业安排')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('更新 AI 估时')).toBeVisible();
  });

  test('38. 课表与作业时间页展示周网格与图例', async ({ page }) => {
    await loginDemo(page);
    await page.goto('/#/pages-assignment/study-schedule');
    await expect(page.getByText('我的一周')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('作业时间表')).toBeVisible();
    await expect(page.getByText('课程表')).toBeVisible();
    await expect(page.getByText('上传课表')).toBeVisible();
  });

  // ==================== AI 助手与设置（26-29）====================

  test('26. AI 助手未配置 API Key 时显示引导横幅', async ({ page }) => {
    await loginDemo(page);
    await page.goto('/#/pages-ai/assistant');
    await expect(page.getByText('尚未配置大模型 API Key', { exact: false })).toBeVisible({ timeout: 10000 });
    await snap(page, '04-ai-assistant');
  });

  test('27. AI 设置页展示五个服务商预设', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages-profile/ai-settings', '选择服务商预设');
    const chips = page.locator('.preset-chip');
    await expect(chips).toHaveCount(5);
    await expect(chips.filter({ hasText: 'DeepSeek' })).toBeVisible();
    await expect(chips.filter({ hasText: '通义千问' })).toBeVisible();
  });

  test('28. AI 模型设置保存 API Key 到本地 SQLite，并同步更新 AI 助手状态栏', async ({ page }) => {
    await loginDemo(page);
    await page.goto('/#/pages-ai/assistant');
    await expect(page.getByText('尚未配置大模型 API Key', { exact: false })).toBeVisible({ timeout: 10000 });

    await page.getByText('尚未配置大模型 API Key', { exact: false }).click();
    await expect(page.getByText('选择服务商预设')).toBeVisible({ timeout: 10000 });
    await page.getByText('通义千问 (DashScope)').click();
    // 输入框顺序：Base URL / API Key / 文本模型 / 视觉模型
    await fillInput(page, 1, 'sk-test-demo-key-123456');
    await snap(page, '05-ai-settings');
    await page.getByText('保存配置到本机 SQLite').click();
    await expect(page.getByText('AI 配置已保存到 SQLite')).toBeVisible({ timeout: 10000 });

    await page.goto('/#/pages-ai/assistant');
    await expect(page.locator('.nav-title', { hasText: 'AI助手' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('尚未配置大模型 API Key', { exact: false })).toHaveCount(0);
  });

  test('29. AI 设置页输入 http 地址显示安全提示', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages-profile/ai-settings', '选择服务商预设');
    await fillInput(page, 0, 'http://example.com/v1');
    await expect(page.getByText('安全提示：Android 端已关闭明文 HTTP 流量', { exact: false })).toBeVisible();
  });

  // ==================== 我的/设置/消息/隐私（30-36）====================

  test('30. 我的页展示账号与本地工具菜单', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages/profile/index', '编辑个人资料');
    await expect(page.getByText('AI 模型设置（API Key）')).toBeVisible();
    await expect(page.getByText('提醒设置（原生通知）')).toBeVisible();
    await expect(page.getByText('消息中心')).toBeVisible();
    await expect(page.getByText('隐私、设备与本地数据')).toBeVisible();
  });

  test('31. 提醒设置页支持测试通知', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages-profile/settings', 'Android 系统通知栏定时提醒');
    await page.getByText('发送测试通知').click();
    await expect(page.getByText('已触发浏览器测试通知')).toBeVisible({ timeout: 10000 });
    await snap(page, '06-reminder-settings');
  });

  test('32. 提醒设置页展示提前提醒时间选项', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages-profile/settings', '提前提醒时间');
    await expect(page.getByText('提前1天')).toBeVisible();
    await expect(page.getByText('提前3小时')).toBeVisible();
    await expect(page.getByText('提前30分钟')).toBeVisible();
    await expect(page.getByText('北京时间 UTC+8')).toBeVisible();
  });

  test('33. 消息中心展示通知与筛选 tab', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages-profile/notifications', '消息中心');
    const tabs = page.locator('.tabs .tab');
    await expect(tabs).toHaveCount(4);
    await expect(tabs.nth(0)).toHaveText('全部');
    await expect(tabs.nth(3)).toHaveText('风险预警');
    await expect(page.getByText('欢迎使用云小铃 Cordova 本地版')).toBeVisible();
  });

  test('34. 消息中心"全部标为已读"后未读列表为空', async ({ page }) => {
    await loginDemo(page);
    await gotoAsMember(page, '/#/pages-profile/notifications', '消息中心');
    await page.getByText('全部标为已读').click();
    await expect(page.getByText('全部标为已读')).toBeVisible();
    await page.locator('.tabs').getByText('未读').click();
    await expect(page.getByText('暂无未读消息')).toBeVisible({ timeout: 10000 });
  });

  test('35. 隐私与本地数据页展示 SQLite 统计', async ({ page }) => {
    await loginDemo(page);
    await page.goto('/#/pages-profile/privacy');
    await expect(page.getByText('Cordova 运行环境与 SQLite 状态')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('yunxiaoling.db')).toBeVisible();
    await expect(page.getByText('账号与本地数据操作')).toBeVisible();
    await snap(page, '07-privacy-sqlite');
  });

  test('36. 隐私政策页展示协议正文', async ({ page }) => {
    await page.goto('/#/pages-profile/privacy?policy=privacy');
    await expect(page.getByText('本地数据存储与权限使用说明')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('云小铃 Cordova 版是一款面向高校学生的本地化作业管理与提醒工具', { exact: false })).toBeVisible();
  });

  // ==================== 首次使用与底部导航（39-40）====================

  test('39. 首次使用说明页展示功能列表', async ({ page }) => {
    await page.goto('/#/pages/auth/onboarding');
    await expect(page.getByText('欢迎使用云小铃 Cordova 版')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('本地 SQLite 存储')).toBeVisible();
    await expect(page.getByText('Android 原生截止提醒')).toBeVisible();
    await expect(page.getByText('一键导出系统日历')).toBeVisible();
    await expect(page.getByText('直连个人 AI API Key')).toBeVisible();
  });

  test('40. 底部导航在主要 tab 间切换', async ({ page }) => {
    await loginDemo(page);
    await page.locator('.tab-item[aria-label="课程"]').click();
    await expect(page.locator('.nav-title', { hasText: '我的课程' })).toBeVisible({ timeout: 10000 });
    await page.locator('.tab-item[aria-label="我的"]').click();
    await expect(page.locator('.nav-title', { hasText: '我的' })).toBeVisible({ timeout: 10000 });
    await page.locator('.tab-item[aria-label="首页"]').click();
    await expect(page.getByText('待完成作业')).toBeVisible({ timeout: 10000 });
  });
});
