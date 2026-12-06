var timers = {};

function formatIcsDate(ms) {
  var d = new Date(ms);
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

var YunXiaoLingProxy = {
  scheduleReminder: function (success, error, args) {
    var opts = args[0] || {};
    var id = String(opts.id || Date.now());
    var delay = Number(opts.triggerAtMs || 0) - Date.now();
    if (timers[id]) {
      clearTimeout(timers[id]);
      delete timers[id];
    }
    if (delay > 0 && delay < 2147483647) {
      timers[id] = setTimeout(function () {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification(opts.title || '云小铃提醒', { body: opts.body || '' });
        }
      }, delay);
    }
    success({ scheduled: delay > 0, id: id, triggerAtMs: opts.triggerAtMs });
  },

  cancelReminder: function (success, error, args) {
    var id = String(args[0] || '');
    if (timers[id]) {
      clearTimeout(timers[id]);
      delete timers[id];
    }
    success();
  },

  sendTestNotification: function (success, error, args) {
    var opts = args[0] || {};
    if (typeof Notification !== 'undefined') {
      if (Notification.permission === 'granted') {
        new Notification(opts.title || '云小铃测试提醒', { body: opts.body || '' });
      } else if (Notification.permission !== 'denied') {
        Notification.requestPermission().then(function (perm) {
          if (perm === 'granted') {
            new Notification(opts.title || '云小铃测试提醒', { body: opts.body || '' });
          }
        });
      }
    }
    success({ sent: true, mode: 'browser' });
  },

  addToCalendar: function (success, error, args) {
    var opts = args[0] || {};
    var start = Number(opts.startTimeMs || Date.now() + 3600000);
    var end = Number(opts.endTimeMs || start + 1800000);
    var ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//YunXiaoLing//Cordova//CN',
      'BEGIN:VEVENT',
      'DTSTART:' + formatIcsDate(start),
      'DTEND:' + formatIcsDate(end),
      'SUMMARY:' + String(opts.title || '作业截止').replace(/\n/g, ' '),
      'DESCRIPTION:' + String(opts.description || '').replace(/\n/g, '\\n'),
      'LOCATION:' + String(opts.location || '云小铃'),
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');
    try {
      var blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = (opts.title || 'assignment') + '.ics';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      success({ opened: true, mode: 'ics' });
    } catch (e) {
      error('导出日历文件失败');
    }
  },

  startSpeechRecognition: function (success, error, args) {
    var SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      var fallback = window.prompt('当前浏览器不支持原生语音识别，可直接输入模拟语音转写内容：', '');
      if (fallback && fallback.trim()) {
        success({ text: fallback.trim() });
      } else {
        error('语音输入已取消');
      }
      return;
    }
    try {
      var rec = new SpeechRec();
      rec.lang = (args[0] && args[0].language) || 'zh-CN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = function (e) {
        var text = e.results && e.results[0] && e.results[0][0] ? e.results[0][0].transcript : '';
        if (text) success({ text: text });
        else error('未识别到语音内容');
      };
      rec.onerror = function () {
        error('浏览器语音识别失败，请改用文字输入');
      };
      rec.start();
    } catch (e) {
      error('启动语音识别失败');
    }
  },

  stopSpeechRecognition: function (success) {
    success();
  },

  shareText: function (success, error, args) {
    var opts = args[0] || {};
    var text = opts.text || '';
    if (navigator.share) {
      navigator.share({ title: opts.title || '云小铃', text: text }).then(
        function () { success({ shared: true }); },
        function () { error('已取消分享'); }
      );
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { success({ shared: true, copied: true }); },
        function () { error('复制分享内容失败'); }
      );
      return;
    }
    success({ shared: true, copied: false });
  },

  vibrate: function (success, error, args) {
    if (navigator.vibrate) navigator.vibrate(Number(args[0] || 120));
    success();
  },

  httpPostJson: function (success, error, args) {
    var opts = args[0] || {};
    fetch(opts.url, {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {}),
      body: opts.body || '{}'
    }).then(function (resp) {
      return resp.text().then(function (body) {
        success({ status: resp.status, body: body });
      });
    }).catch(function (e) {
      error('网络请求失败: ' + (e && e.message ? e.message : String(e)));
    });
  },

  openExactAlarmSettings: function (success) {
    success({ opened: false, mode: 'browser' });
  }
};

require('cordova/exec/proxy').add('YunXiaoLingNative', YunXiaoLingProxy);
