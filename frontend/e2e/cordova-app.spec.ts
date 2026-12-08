import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const screenshotDir = process.env.E2E_SCREENSHOT_DIR
  ? resolve(process.env.E2E_SCREENSHOT_DIR)
  : '';
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });

async function snap(page: import('@playwright/test').Page, name: string) {
  if (!screenshotDir) return;
  await page.screenshot({ path: resolve(screenshotDir, `${name}.png`), fullPage: false });
}

test.describe('云小铃 Cordova 本地 SQLite 全流程验证', () => {
  test('无微信假胶囊，一键演示登录后首页与 SQLite 数据正常持久化', async ({ page }) => {
    await page.goto('/#/pages/auth/login');
    await expect(page.getByText('云小铃 · 移动作业助手')).toBeVisible();
    await expect(page.locator('.capsule')).toHaveCount(0);
    await snap(page, '01-login');

    await page.getByText('一键演示登录（预置课程与作业）').click();
    await expect(page.getByText('待完成作业')).toBeVisible({ timeout: 15000 });
    await expect(
      page.locator('.task-title', { hasText: 'Cordova 自定义插件与 SQLite 期末项目打包' }),
    ).toBeVisible();
    await snap(page, '02-home');

    // 刷新页面，验证 SQLite (sql.js + IndexedDB) 持久化与会话恢复
    await page.reload();
    await expect(page.getByText('待完成作业')).toBeVisible({ timeout: 15000 });
    await expect(
      page.locator('.task-title', { hasText: 'Cordova 自定义插件与 SQLite 期末项目打包' }),
    ).toBeVisible();
  });

  test('打开作业详情校验自定义插件按钮（导出日历/系统分享）并完成作业', async ({ page }) => {
    await page.goto('/#/pages/auth/login');
    await page.getByText('一键演示登录（预置课程与作业）').click();
    await expect(page.getByText('待完成作业')).toBeVisible({ timeout: 15000 });

    // 点击待完成作业卡片进入详情
    await page
      .locator('.task-title', { hasText: 'Cordova 自定义插件与 SQLite 期末项目打包' })
      .click();
    await expect(page.getByText('导出到手机日历')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('分享作业信息')).toBeVisible();
    await expect(page.getByText('本地 SQLite 持久化')).toBeVisible();
    await snap(page, '03-assignment-detail');

    // 标记完成并确认
    await page.getByText('标记完成', { exact: true }).click();
    await expect(page.getByText('确认这项作业已办妥？')).toBeVisible();
    await page.getByText('确认完成', { exact: true }).click();
    await expect(page.getByText('这项作业已标记为完成。')).toBeVisible();
  });

  test('AI 模型设置保存 API Key 到本地 SQLite，并同步更新 AI 助手状态栏', async ({ page }) => {
    await page.goto('/#/pages/auth/login');
    await page.getByText('一键演示登录（预置课程与作业）').click();
    await expect(page.getByText('待完成作业')).toBeVisible({ timeout: 15000 });

    // 未配置 API Key 时 AI 助手提示引导横幅
    await page.goto('/#/pages-ai/assistant');
    await expect(page.getByText('尚未配置大模型 API Key')).toBeVisible({ timeout: 10000 });
    await snap(page, '04-ai-assistant');

    // 点击进入 AI 模型设置并保存配置
    await page.getByText('尚未配置大模型 API Key').click();
    await expect(page.getByText('选择服务商预设')).toBeVisible({ timeout: 10000 });
    await page.getByText('通义千问 (DashScope)').click();
    await page.locator('input').nth(1).fill('sk-test-demo-key-123456');
    await snap(page, '05-ai-settings');
    await page.getByText('保存配置到本机 SQLite').click();
    await expect(page.getByText('AI 配置已保存到 SQLite')).toBeVisible({ timeout: 10000 });

    // 回到 AI 助手，未配置横幅消失
    await page.goto('/#/pages-ai/assistant');
    await expect(page.locator('.nav-title', { hasText: 'AI助手' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('尚未配置大模型 API Key')).toHaveCount(0);
  });

  test('提醒设置页支持测试通知，隐私与本地数据页展示 SQLite 统计', async ({ page }) => {
    await page.goto('/#/pages/auth/login');
    await page.getByText('一键演示登录（预置课程与作业）').click();
    await expect(page.getByText('待完成作业')).toBeVisible({ timeout: 15000 });

    await page.goto('/#/pages-profile/settings');
    await expect(page.getByText('Android 系统通知栏定时提醒')).toBeVisible({ timeout: 10000 });
    await page.getByText('发送测试通知').click();
    await expect(page.getByText('已触发浏览器测试通知')).toBeVisible({ timeout: 10000 });
    await snap(page, '06-reminder-settings');

    await page.goto('/#/pages-profile/privacy');
    await expect(page.getByText('Cordova 运行环境与 SQLite 状态')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('yunxiaoling.db')).toBeVisible();
    await snap(page, '07-privacy-sqlite');
  });
});
