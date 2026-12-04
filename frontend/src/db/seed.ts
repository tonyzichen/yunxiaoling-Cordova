/** @description 演示账号示例数据初始化与重置（SQLite 持久化）。 */
import { dbQuery, dbQueryOne, dbRun } from './sqlite';
import { cancelNativeReminder } from '../native/yunxiaolingPlugin';

export const DEMO_USER_ID = 'user_demo_ynu';
export const DEMO_USERNAME = 'demo';
export const DEMO_NICKNAME = '云小铃体验同学';

function hoursFromNow(hours: number): string {
  const d = new Date(Date.now() + hours * 3600_000);
  d.setMinutes(0, 0, 0);
  return d.toISOString();
}

export async function hashPassword(plain: string): Promise<string> {
  const input = `yxl::v1::${plain}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // 无 WebCrypto 环境下的确定性摘要回退
  let h1 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return 'fnv_' + (h1 >>> 0).toString(16).padStart(8, '0');
}

export async function ensureDefaultUserSettings(userId: string): Promise<void> {
  const now = new Date().toISOString();
  const rem = await dbQueryOne('SELECT user_id FROM reminder_settings WHERE user_id = ?', [userId]);
  if (!rem) {
    await dbRun(
      `INSERT INTO reminder_settings
       (user_id, onsite_enabled, native_push_enabled, vibrate_enabled, offset_minutes_json, timezone, updated_at)
       VALUES (?, 1, 1, 1, '[180]', 'Asia/Shanghai', ?)`,
      [userId, now],
    );
  }
  const ai = await dbQueryOne('SELECT user_id FROM ai_settings WHERE user_id = ?', [userId]);
  if (!ai) {
    await dbRun(
      `INSERT INTO ai_settings
       (user_id, provider, base_url, api_key, chat_model, vision_model, updated_at)
       VALUES (?, 'deepseek', 'https://api.deepseek.com/v1', '', 'deepseek-chat', '', ?)`,
      [userId, now],
    );
  } else {
    // 兼容旧版本升级：清理 DeepSeek 默认残留的 qwen-vl-plus 视觉模型值
    await dbRun(
      `UPDATE ai_settings SET vision_model = ''
       WHERE user_id = ? AND provider = 'deepseek' AND vision_model = 'qwen-vl-plus'`,
      [userId],
    );
  }
  const meta = await dbQueryOne('SELECT user_id FROM study_grid_meta WHERE user_id = ?', [userId]);
  if (!meta) {
    await dbRun(
      `INSERT INTO study_grid_meta (user_id, first_week, version, plan_version, updated_at)
       VALUES (?, ?, 1, 1, ?)`,
      [userId, defaultSemesterStart(), now],
    );
  }
}

function defaultSemesterStart(): string {
  const now = new Date();
  const monday = new Date(now);
  const offset = (monday.getDay() + 6) % 7;
  monday.setDate(monday.getDate() - offset - 7 * 9);
  return monday.toISOString().slice(0, 10);
}

/** 为指定用户写入一套完整可演示的课程、作业、课表网格与站内提醒。 */
export async function seedDemoContent(userId: string): Promise<void> {
  const now = new Date().toISOString();
  await ensureDefaultUserSettings(userId);

  const courses = [
    {
      id: `${userId}_c_mobile`,
      name: '移动应用软件开发实训',
      color: '#247aff',
      teacher: '王丽清',
      desc: '基于 Cordova 架构、原生插件开发与 SQLite 移动数据持久化实践。',
      method: 'RAIN_CLASSROOM',
    },
    {
      id: `${userId}_c_dsa`,
      name: '数据结构与算法',
      color: '#21a46f',
      teacher: '李明轩',
      desc: '图论最短路径、平衡树与动态规划实验。',
      method: 'XUETANG',
    },
    {
      id: `${userId}_c_net`,
      name: '计算机网络',
      color: '#ef7b1b',
      teacher: '张文博',
      desc: 'TCP/IP 协议分析与 Wireshark 抓包实验。',
      method: 'EMAIL',
    },
    {
      id: `${userId}_c_eng`,
      name: '学术英语写作',
      color: '#7f56d9',
      teacher: '陈思远',
      desc: '科技论文摘要写作与文献综述练习。',
      method: 'PAPER',
    },
  ];

  for (const c of courses) {
    await dbRun(
      `INSERT OR REPLACE INTO courses
       (id, user_id, name, color, teacher_name, description, default_submission_method, status, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 1, ?, ?)`,
      [c.id, userId, c.name, c.color, c.teacher, c.desc, c.method, now, now],
    );
  }

  const assignments = [
    {
      id: `${userId}_a_1`,
      courseId: courses[0].id,
      title: 'Cordova 自定义插件与 SQLite 期末项目打包',
      desc: '完成云小铃 Cordova 工程打包、自定义原生插件联调及 6 页以内期末课程报告提交至雨课堂。',
      dueAt: hoursFromNow(18),
      method: 'RAIN_CLASSROOM',
      est: 120,
      status: 'NOT_COMPLETED',
      completedAt: null,
      sourceType: 'TEXT',
      sourceText: '请同学们于明天截止前将 Cordova 工程源码与期末报告上传至雨课堂。',
    },
    {
      id: `${userId}_a_2`,
      courseId: courses[1].id,
      title: '实验四：Dijkstra 最短路径算法实现',
      desc: '提交完整 C++/Java 源码及时间复杂度对比实验报告至学习通。',
      dueAt: hoursFromNow(52),
      method: 'XUETANG',
      est: 90,
      status: 'NOT_COMPLETED',
      completedAt: null,
      sourceType: 'FORM',
      sourceText: '学习通实验四：实现带堆优化的 Dijkstra 算法并附测试用例。',
    },
    {
      id: `${userId}_a_3`,
      courseId: courses[2].id,
      title: 'Wireshark TCP 三次握手与拥塞控制分析',
      desc: '截取真实 HTTP/HTTPS 建连报文，整理分析文档并发送至课程邮箱。',
      dueAt: hoursFromNow(110),
      method: 'EMAIL',
      est: 60,
      status: 'NOT_COMPLETED',
      completedAt: null,
      sourceType: 'FORM',
      sourceText: '请将抓包截图与分析 PDF 发送到助教邮箱。',
    },
    {
      id: `${userId}_a_4`,
      courseId: courses[3].id,
      title: 'Unit 6 科技论文摘要仿写（纸质版）',
      desc: '手写或打印一篇 200 词英文摘要，下周上课现场提交。',
      dueAt: hoursFromNow(160),
      method: 'PAPER',
      est: 45,
      status: 'NOT_COMPLETED',
      completedAt: null,
      sourceType: 'FORM',
      sourceText: null,
    },
    {
      id: `${userId}_a_5`,
      courseId: courses[1].id,
      title: '第三章二叉树遍历书面作业',
      desc: '完成教材 P98 第 3、5、8 题并拍照上传学习通。',
      dueAt: hoursFromNow(70),
      method: 'XUETANG',
      est: 40,
      status: 'COMPLETED',
      completedAt: now,
      sourceType: 'FORM',
      sourceText: null,
    },
    {
      id: `${userId}_a_6`,
      courseId: courses[0].id,
      title: '第 8 周 Cordova 环境搭建与插件调研',
      desc: '已完成本地 Cordova CLI 调研与插件能力对比笔记。',
      dueAt: hoursFromNow(-36),
      method: 'RAIN_CLASSROOM',
      est: 60,
      status: 'COMPLETED',
      completedAt: hoursFromNow(-48),
      sourceType: 'FORM',
      sourceText: null,
    },
  ];

  for (const a of assignments) {
    await dbRun(
      `INSERT OR REPLACE INTO assignments
       (id, user_id, course_id, title, description, due_at, submission_method, estimated_minutes,
        completion_status, completed_at, source_type, source_text, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        a.id,
        userId,
        a.courseId,
        a.title,
        a.desc,
        a.dueAt,
        a.method,
        a.est,
        a.status,
        a.completedAt,
        a.sourceType,
        a.sourceText,
        now,
        now,
      ],
    );
  }

  // 初始化周课表与推荐作业时段（每天 6 个时段：0~5 对应上午/下午/晚上各两段）
  const classCells: [number, number, string][] = [
    [1, 0, '数据结构与算法'],
    [1, 2, '计算机网络'],
    [2, 0, '移动应用软件开发实训'],
    [2, 1, '移动应用软件开发实训'],
    [3, 0, '学术英语写作'],
    [3, 2, '数据结构与算法'],
    [4, 2, '移动应用软件开发实训'],
    [5, 0, '计算机网络'],
  ];
  const classMap = new Map(classCells.map(([w, s, name]) => [`${w}_${s}`, name]));

  await dbRun('DELETE FROM study_grid_cells WHERE user_id = ?', [userId]);
  for (let weekday = 1; weekday <= 7; weekday++) {
    for (let slot = 0; slot < 6; slot++) {
      const courseName = classMap.get(`${weekday}_${slot}`);
      const state = courseName ? 'CLASS' : slot >= 4 || (weekday >= 6 && slot >= 1 && slot <= 4) ? 'WORK' : 'FREE';
      const cellId = `${userId}_w_${weekday}_${slot}`;
      await dbRun(
        `INSERT INTO study_grid_cells
         (id, user_id, scope, weekday, date_key, slot, state, courses_json, needs_review, manual)
         VALUES (?, ?, 'WEEKLY', ?, '', ?, ?, ?, 0, 0)`,
        [cellId, userId, weekday, slot, state, JSON.stringify(courseName ? [courseName] : [])],
      );
    }
  }

  await dbRun(
    `INSERT OR REPLACE INTO notifications
     (id, user_id, title, body, kind, assignment_id, course_id, read_at, created_at)
     VALUES (?, ?, ?, ?, 'REMINDER', ?, ?, NULL, ?)`,
    [
      `${userId}_n_welcome`,
      userId,
      '欢迎使用云小铃 Cordova 本地版',
      '已为你初始化本地 SQLite 示例课程与作业。可在「我的 → 提醒设置」测试 Android 系统通知，或在「AI 模型设置」填入 API Key 启用 AI 助手。',
      assignments[0].id,
      courses[0].id,
      now,
    ],
  );
  await dbRun(
    `INSERT OR REPLACE INTO notifications
     (id, user_id, title, body, kind, assignment_id, course_id, read_at, created_at)
     VALUES (?, ?, ?, ?, 'DEADLINE', ?, ?, NULL, ?)`,
    [
      `${userId}_n_due`,
      userId,
      '一天内截止提醒',
      '《Cordova 自定义插件与 SQLite 期末项目打包》将在 24 小时内截止，请抓紧收尾。',
      assignments[0].id,
      courses[0].id,
      now,
    ],
  );
}

/** 清空并重建当前账号的演示数据，同时清理旧提醒并为新演示作业重新排期。 */
export async function resetUserDemoData(userId: string): Promise<void> {
  const rows = await dbQuery<{ id: string }>('SELECT id FROM assignments WHERE user_id = ?', [userId]);
  for (const row of rows) {
    await cancelNativeReminder(row.id);
  }
  await dbRun('DELETE FROM assignment_changes WHERE assignment_id IN (SELECT id FROM assignments WHERE user_id = ?)', [userId]);
  await dbRun('DELETE FROM assignments WHERE user_id = ?', [userId]);
  await dbRun('DELETE FROM courses WHERE user_id = ?', [userId]);
  await dbRun('DELETE FROM study_grid_cells WHERE user_id = ?', [userId]);
  await dbRun('DELETE FROM study_plans WHERE user_id = ?', [userId]);
  await dbRun('DELETE FROM notifications WHERE user_id = ?', [userId]);
  await seedDemoContent(userId);
  const { syncAllNativeReminders } = await import('../services/notificationService');
  await syncAllNativeReminders(userId);
}
