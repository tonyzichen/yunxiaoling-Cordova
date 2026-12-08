# 云小铃（YunXiaoLing）Cordova 移动应用

基于 **Apache Cordova 12 + cordova-android 15.1.0 + Vue 3 + TypeScript + Pinia + Wot UI + 本地 SQLite** 构建的校园作业管理与智能提醒混合移动应用（2026 秋季《移动应用软件开发实训》期末考核改造版）。

## 核心技术与课程知识点

1. **Cordova 混合移动架构**：标准 `config.xml`（锁定 engine 与 minSdk 24 / targetSdk 36）、`www/`、`custom-plugins/` 目录结构，支持 **Android APK** 与 **Browser** 双端运行；状态栏采用 `cordova-android@15` 内置 SystemBar 与 `AndroidEdgeToEdge` 配置管理。
2. **本地 SQLite 关系型数据存储**：
   - Android 端使用 `cordova-sqlite-storage` 操作本地原生 SQLite 数据库 `yunxiaoling.db`（10 张规范化业务表：`users`、`courses`、`assignments`、`assignment_changes`、`study_grid_meta`、`study_grid_cells`、`study_plans`、`reminder_settings`、`notifications`、`ai_settings`）。
   - Browser 预览端使用同构 `sql.js`（WASM）+ IndexedDB 自动持久化，双端执行完全一致的 SQL 语句。
   - 完全离线自包含，无需部署任何远端业务后端。
3. **Cordova 标准插件**：
   - `cordova-sqlite-storage`：本地关系型数据库存储
   - `cordova-plugin-camera`：调用相机拍照或相册选图（用于作业通知/课表视觉识别）
   - `cordova-plugin-network-information`：网络连通性检测
   - `cordova-plugin-device`：设备型号与操作系统版本读取
4. **自定义 Cordova 插件（`custom-plugins/cordova-plugin-yunxiaoling`）**：
   - 包含完整 `plugin.xml`（含 `<engines>` 版本约束）、`www/YunXiaoLingNative.js`（`cordova.exec` 桥接）、Android 原生 Java（`YunXiaoLingPlugin.java`、`ReminderAlarmReceiver.java`、`ReminderStore.java`、`BootReceiver.java`）及 Browser 兼容层（`YunXiaoLingProxy.js`）。
   - 实现五大原生能力：
     1. **Android 系统通知栏定时截止提醒**（`NotificationManager` + `AlarmManager` 精确闹钟 + `SharedPreferences` 防碰撞唯一 ID 持久化 + `BootReceiver` 开机自动恢复；作业完成、删课、注销账号自动取消闹钟）
     2. **一键导出作业到手机系统日历**（`CalendarContract.Events` Intent）
     3. **Android 原生语音识别转文字**（`RecognizerIntent.ACTION_RECOGNIZE_SPEECH` + 动态麦克风权限，用于 AI 语音记作业）
     4. **系统原生分享与紧急震动反馈**（`Intent.ACTION_SEND` + `Vibrator`）
     5. **Android 原生 HTTPS JSON 请求**（`HttpURLConnection` 后台线程，直连用户配置的 OpenAI 兼容大模型时彻底规避 WebView CORS 限制）
5. **AI 助手（用户自填 API Key 直连）**：
   - 不设本地假解析引擎；用户在「我的 → AI 模型设置」填入任意 OpenAI 兼容协议 HTTPS API Key（支持 DeepSeek / 通义千问 / 硅基流动 / OpenAI / 自定义），Key 经本地混淆后仅保存在本机 SQLite（卸载或注销即清除）。
   - 支持通知文字提取、截图视觉识别（无视觉模型时会明确提示引导切换）、课表图片批量导入、对话记作业，以及基于本地 SQLite 真实待办快照的 RAG 智能查询。

---

## 环境要求（严格匹配 `cordova-android@15.1.0`）

- **Node.js**：`>= 20.17.0`（22.x 需 `>= 22.9.0`，推荐 **22.9.0+**）及 `npm`
- **Cordova CLI**：`12.0.0`（已精确锁定在 `devDependencies`，可直接通过 `npx cordova` 运行）
- **Android 打包环境**（仅编译 APK 时需要）：
  - **JDK**：`17 ~ 24`（Gradle 8.14.2 官方支持范围，**请勿使用 JDK 25+**；推荐使用 Android Studio 内置 JBR）
  - **Android SDK**：`Platform 36`（targetSdk 36 / minSdk 24）+ `Build-Tools 36.x`
  - **Gradle**：`8.14.2` + `AGP 8.10.1`（由 `cordova-android@15.1.0` 自带 wrapper 提供，无需单独安装）

---

## 快速复现与运行步骤

### 1. 安装依赖

> 根目录已通过 `.npmrc` 显式配置国内 npm 镜像（`https://registry.npmmirror.com/`），与 `package-lock.json` 保持一致；如需切回官方源可修改 `.npmrc` 后重新生成 lock 文件。

```bash
cd yunxiaoling-cordova
npm ci
npm run install:frontend
```

### 2. 浏览器端实时预览（界面与本地 SQLite 验证）

```bash
npm run dev
```

浏览器打开 `http://127.0.0.1:5176`，点击登录页的 **「一键演示登录（预置课程与作业）」** 即可验证首页、作业、日历、本地智能规划、课程、提醒配置与数据持久化。

> **注意**：浏览器预览受浏览器同源策略（CORS）限制，无法跨域直连 DeepSeek / OpenAI 等大模型接口；完整 AI 助手与 Android 原生通知/日历/语音能力请在 **Android 端 APK** 中体验（Android 端通过自定义插件原生 `HttpURLConnection` 绕过 CORS）。

### 3. 编译前端产物至 Cordova `www/`

```bash
npm run typecheck
npm run build:www
```

### 4. 运行自动化验证

```bash
# 本地 SQLite 数据层与业务服务单元测试
npm run test:unit

# Playwright 浏览器端到端回归测试
npm run test:e2e
```

### 5. 构建 Android APK

```bash
# 从仓库克隆后首次构建，显式锁定平台版本（会自动安装 package.json 中的全部插件及自定义插件）：
npx cordova platform add android@15.1.0
npm run android:build

# 若修改了 custom-plugins/cordova-plugin-yunxiaoling 原生代码，需重装自定义插件后再构建：
npx cordova plugin remove cordova-plugin-yunxiaoling
npx cordova plugin add ./custom-plugins/cordova-plugin-yunxiaoling
npm run android:build
```

编译成功后 APK 位于：`platforms/android/app/build/outputs/apk/debug/app-debug.apk`。

---

## 目录结构

```text
yunxiaoling-cordova/
├── config.xml                              # Cordova 全局配置、engine 锁定与 min/targetSdk
├── package.json                            # 根目录构建脚本、Node engines 与精确 Cordova 版本
├── README.md                               # 环境复现与使用说明
├── custom-plugins/
│   └── cordova-plugin-yunxiaoling/         # 自定义 Cordova 插件源码
│       ├── plugin.xml
│       ├── www/YunXiaoLingNative.js
│       └── src/
│           ├── android/YunXiaoLingPlugin.java
│           ├── android/ReminderAlarmReceiver.java
│           ├── android/ReminderStore.java
│           ├── android/BootReceiver.java
│           └── browser/YunXiaoLingProxy.js
├── frontend/                               # Vue 3 + TypeScript + Pinia + Wot UI 前端源码
│   └── src/
│       ├── native/                         # Cordova 插件 TypeScript 封装
│       ├── db/                             # 双端同构 SQLite 引擎、建表 DDL 与演示数据
│       ├── services/                       # 本地业务服务与直连 OpenAI 兼容 AI 服务
│       ├── pages/                          # 首页、作业、课程、日历、我的、登录
│       ├── pages-ai/                       # AI 助手、通知提取、课表导入
│       ├── pages-assignment/               # 作业表单、完成确认、未来七天、智能规划
│       ├── pages-course/                   # 课程编辑
│       └── pages-profile/                  # AI 模型设置、原生提醒设置、消息中心、隐私与设备状态
├── scripts/                                # www 同步脚本与自动化单元测试
└── www/                                    # 编译输出目录（供 Cordova 打包消费）
```
