var exec = require('cordova/exec');

var SERVICE = 'YunXiaoLingNative';

var YunXiaoLingNative = {
  /**
   * 预约 Android 系统通知栏定时截止提醒
   * @param {Object} options { id, title, body, triggerAtMs, assignmentId, vibrate }
   */
  scheduleReminder: function (options, success, error) {
    exec(success, error, SERVICE, 'scheduleReminder', [options || {}]);
  },

  /**
   * 取消已预约的系统通知栏提醒
   * @param {string} id 提醒标识（如作业 ID）
   */
  cancelReminder: function (id, success, error) {
    exec(success, error, SERVICE, 'cancelReminder', [String(id || '')]);
  },

  /**
   * 立即发送一条测试通知并可选震动
   * @param {Object} options { title, body, vibrate }
   */
  sendTestNotification: function (options, success, error) {
    exec(success, error, SERVICE, 'sendTestNotification', [options || {}]);
  },

  /**
   * 导出作业到手机系统日历
   * @param {Object} options { title, description, startTimeMs, endTimeMs, location }
   */
  addToCalendar: function (options, success, error) {
    exec(success, error, SERVICE, 'addToCalendar', [options || {}]);
  },

  /**
   * 调用 Android 原生语音识别转文字
   * @param {Object} options { language, prompt }
   */
  startSpeechRecognition: function (options, success, error) {
    exec(success, error, SERVICE, 'startSpeechRecognition', [options || {}]);
  },

  /**
   * 停止语音识别监听
   */
  stopSpeechRecognition: function (success, error) {
    exec(success, error, SERVICE, 'stopSpeechRecognition', []);
  },

  /**
   * 调用系统原生分享面板分享作业文字
   * @param {Object} options { title, text }
   */
  shareText: function (options, success, error) {
    exec(success, error, SERVICE, 'shareText', [options || {}]);
  },

  /**
   * 触发设备震动反馈
   * @param {number} durationMs 震动时长（毫秒）
   */
  vibrate: function (durationMs, success, error) {
    exec(success, error, SERVICE, 'vibrate', [Number(durationMs || 120)]);
  },

  /**
   * Android 原生 HTTPS JSON POST（规避 WebView CORS 限制，用于直连 OpenAI 兼容大模型）
   * @param {Object} options { url, headers, body, timeoutMs }
   */
  httpPostJson: function (options, success, error) {
    exec(success, error, SERVICE, 'httpPostJson', [options || {}]);
  },

  /**
   * 打开 Android 12+ 系统「闹钟和提醒」精确闹钟授权页
   */
  openExactAlarmSettings: function (success, error) {
    exec(success, error, SERVICE, 'openExactAlarmSettings', []);
  }
};

module.exports = YunXiaoLingNative;
