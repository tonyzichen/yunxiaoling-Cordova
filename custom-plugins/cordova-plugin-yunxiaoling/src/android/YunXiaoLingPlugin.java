package edu.ynu.yunxiaoling.plugin;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.CalendarContract;
import android.provider.Settings;
import android.speech.RecognizerIntent;

import org.apache.cordova.CallbackContext;
import org.apache.cordova.CordovaPlugin;
import org.apache.cordova.PermissionHelper;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.Locale;

/**
 * 云小铃自定义 Cordova Android 原生插件。
 * 提供系统通知栏定时提醒、导出系统日历、原生语音识别转文字、系统分享、震动反馈与原生 HTTPS JSON 请求。
 */
public class YunXiaoLingPlugin extends CordovaPlugin {

    public static final String CHANNEL_ID = "yunxiaoling_deadlines";
    private static final String PERMISSION_POST_NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS";
    private static final int REQ_CODE_SPEECH = 41001;
    private static final int REQ_CODE_PERM_NOTIFICATION = 41002;
    private static final int REQ_CODE_PERM_AUDIO = 41003;

    private CallbackContext pendingSpeechCallback;
    private JSONObject pendingSpeechOptions;
    private CallbackContext pendingNotifyCallback;
    private String pendingNotifyAction;
    private JSONObject pendingNotifyOptions;

    @Override
    public boolean execute(String action, JSONArray args, CallbackContext callbackContext) throws JSONException {
        if ("scheduleReminder".equals(action)) {
            JSONObject opts = args.optJSONObject(0);
            ensureNotificationPermissionAndRun("scheduleReminder", opts != null ? opts : new JSONObject(), callbackContext);
            return true;
        }
        if ("cancelReminder".equals(action)) {
            String id = args.optString(0, "");
            cancelReminder(id, callbackContext);
            return true;
        }
        if ("sendTestNotification".equals(action)) {
            JSONObject opts = args.optJSONObject(0);
            ensureNotificationPermissionAndRun("sendTestNotification", opts != null ? opts : new JSONObject(), callbackContext);
            return true;
        }
        if ("addToCalendar".equals(action)) {
            JSONObject opts = args.optJSONObject(0);
            addToCalendar(opts != null ? opts : new JSONObject(), callbackContext);
            return true;
        }
        if ("startSpeechRecognition".equals(action)) {
            JSONObject opts = args.optJSONObject(0);
            startSpeechWithPermission(opts != null ? opts : new JSONObject(), callbackContext);
            return true;
        }
        if ("stopSpeechRecognition".equals(action)) {
            // Android 端使用系统 RecognizerIntent 弹窗托管语音生命周期，取消/结束由系统对话框控制，此处为兼容占位。
            JSONObject res = new JSONObject();
            res.put("stopped", true);
            res.put("managedBySystemDialog", true);
            callbackContext.success(res);
            return true;
        }
        if ("shareText".equals(action)) {
            JSONObject opts = args.optJSONObject(0);
            shareText(opts != null ? opts : new JSONObject(), callbackContext);
            return true;
        }
        if ("vibrate".equals(action)) {
            long duration = Math.max(20L, Math.min(2000L, args.optLong(0, 120L)));
            doVibrate(duration);
            callbackContext.success();
            return true;
        }
        if ("httpPostJson".equals(action)) {
            JSONObject opts = args.optJSONObject(0);
            httpPostJson(opts != null ? opts : new JSONObject(), callbackContext);
            return true;
        }
        if ("openExactAlarmSettings".equals(action)) {
            openExactAlarmSettings(callbackContext);
            return true;
        }
        return false;
    }

    private void ensureNotificationPermissionAndRun(String action, JSONObject opts, CallbackContext callbackContext) {
        if (Build.VERSION.SDK_INT >= 33 && !PermissionHelper.hasPermission(this, PERMISSION_POST_NOTIFICATIONS)) {
            pendingNotifyCallback = callbackContext;
            pendingNotifyAction = action;
            pendingNotifyOptions = opts;
            PermissionHelper.requestPermission(this, REQ_CODE_PERM_NOTIFICATION, PERMISSION_POST_NOTIFICATIONS);
            return;
        }
        runNotificationAction(action, opts, callbackContext);
    }

    private void runNotificationAction(String action, JSONObject opts, CallbackContext callbackContext) {
        if ("scheduleReminder".equals(action)) {
            scheduleReminder(opts, callbackContext);
        } else {
            sendTestNotification(opts, callbackContext);
        }
    }

    private void scheduleReminder(JSONObject opts, CallbackContext callbackContext) {
        try {
            Context context = cordova.getActivity().getApplicationContext();
            ensureNotificationChannel(context);

            String id = opts.optString("id", String.valueOf(System.currentTimeMillis()));
            String title = opts.optString("title", "云小铃作业截止提醒");
            String body = opts.optString("body", "你有一项待完成作业即将截止，请及时处理。");
            long triggerAtMs = opts.optLong("triggerAtMs", System.currentTimeMillis() + 60000L);
            String assignmentId = opts.optString("assignmentId", "");
            boolean vibrate = opts.optBoolean("vibrate", true);

            if (triggerAtMs <= System.currentTimeMillis()) {
                ReminderStore.cancelAndRemove(context, id);
                JSONObject res = new JSONObject();
                res.put("scheduled", false);
                res.put("exact", false);
                res.put("reason", "TRIGGER_IN_PAST");
                callbackContext.success(res);
                return;
            }

            ReminderStore.ScheduleOutcome outcome = ReminderStore.scheduleAndPersist(
                    context, id, title, body, triggerAtMs, assignmentId, vibrate
            );

            JSONObject res = new JSONObject();
            res.put("scheduled", outcome.scheduled);
            res.put("exact", outcome.exact);
            res.put("requestCode", outcome.requestCode);
            res.put("id", id);
            res.put("triggerAtMs", triggerAtMs);
            callbackContext.success(res);
        } catch (Exception e) {
            callbackContext.error("预约系统提醒失败: " + e.getMessage());
        }
    }

    private void cancelReminder(String id, CallbackContext callbackContext) {
        try {
            Context context = cordova.getActivity().getApplicationContext();
            ReminderStore.cancelAndRemove(context, id);
            callbackContext.success();
        } catch (Exception e) {
            callbackContext.error("取消系统提醒失败: " + e.getMessage());
        }
    }

    private void openExactAlarmSettings(CallbackContext callbackContext) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                intent.setData(Uri.parse("package:" + cordova.getActivity().getPackageName()));
                cordova.getActivity().startActivity(intent);
            } else {
                Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + cordova.getActivity().getPackageName()));
                cordova.getActivity().startActivity(intent);
            }
            JSONObject res = new JSONObject();
            res.put("opened", true);
            callbackContext.success(res);
        } catch (Exception e) {
            callbackContext.error("无法打开精确闹钟设置页: " + e.getMessage());
        }
    }

    private void sendTestNotification(JSONObject opts, CallbackContext callbackContext) {
        try {
            Context context = cordova.getActivity().getApplicationContext();
            ensureNotificationChannel(context);

            String title = opts.optString("title", "云小铃测试提醒");
            String body = opts.optString("body", "Android 原生系统通知与自定义 Cordova 插件工作正常！");
            boolean vibrate = opts.optBoolean("vibrate", true);

            Intent launchIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent contentIntent = launchIntent != null
                    ? PendingIntent.getActivity(context, 9001, launchIntent, flags)
                    : null;

            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(context, CHANNEL_ID)
                    : new Notification.Builder(context);

            int iconRes = context.getApplicationInfo().icon;
            builder.setSmallIcon(iconRes != 0 ? iconRes : android.R.drawable.ic_popup_reminder)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setAutoCancel(true);

            if (contentIntent != null) {
                builder.setContentIntent(contentIntent);
            }
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                builder.setPriority(Notification.PRIORITY_HIGH);
            }

            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify((int) (System.currentTimeMillis() % 100000), builder.build());
            }
            if (vibrate) {
                doVibrate(160L);
            }
            JSONObject res = new JSONObject();
            res.put("sent", true);
            callbackContext.success(res);
        } catch (Exception e) {
            callbackContext.error("发送测试通知失败: " + e.getMessage());
        }
    }

    private void addToCalendar(JSONObject opts, CallbackContext callbackContext) {
        try {
            String title = opts.optString("title", "作业截止提醒");
            String description = opts.optString("description", "");
            String location = opts.optString("location", "云小铃");
            long startMs = opts.optLong("startTimeMs", System.currentTimeMillis() + 3600000L);
            long endMs = opts.optLong("endTimeMs", startMs + 1800000L);

            Intent intent = new Intent(Intent.ACTION_INSERT)
                    .setData(CalendarContract.Events.CONTENT_URI)
                    .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, startMs)
                    .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, endMs)
                    .putExtra(CalendarContract.Events.TITLE, title)
                    .putExtra(CalendarContract.Events.DESCRIPTION, description)
                    .putExtra(CalendarContract.Events.EVENT_LOCATION, location);

            cordova.getActivity().startActivity(intent);
            JSONObject res = new JSONObject();
            res.put("opened", true);
            callbackContext.success(res);
        } catch (Exception e) {
            callbackContext.error("无法打开系统日历: " + e.getMessage());
        }
    }

    private void startSpeechWithPermission(JSONObject opts, CallbackContext callbackContext) {
        if (!PermissionHelper.hasPermission(this, Manifest.permission.RECORD_AUDIO)) {
            pendingSpeechCallback = callbackContext;
            pendingSpeechOptions = opts;
            PermissionHelper.requestPermission(this, REQ_CODE_PERM_AUDIO, Manifest.permission.RECORD_AUDIO);
            return;
        }
        launchSpeechRecognizer(opts, callbackContext);
    }

    private void launchSpeechRecognizer(JSONObject opts, CallbackContext callbackContext) {
        try {
            String language = opts.optString("language", Locale.CHINA.toLanguageTag());
            String prompt = opts.optString("prompt", "请说出要记录的作业或查询内容");

            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
            intent.putExtra(RecognizerIntent.EXTRA_PROMPT, prompt);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);

            pendingSpeechCallback = callbackContext;
            cordova.startActivityForResult(this, intent, REQ_CODE_SPEECH);
        } catch (Exception e) {
            pendingSpeechCallback = null;
            callbackContext.error("当前设备未安装系统语音识别服务，请使用文字输入");
        }
    }

    private void shareText(JSONObject opts, CallbackContext callbackContext) {
        try {
            String title = opts.optString("title", "分享作业");
            String text = opts.optString("text", "");
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType("text/plain");
            sendIntent.putExtra(Intent.EXTRA_SUBJECT, title);
            sendIntent.putExtra(Intent.EXTRA_TEXT, text);
            Intent chooser = Intent.createChooser(sendIntent, title);
            cordova.getActivity().startActivity(chooser);
            JSONObject res = new JSONObject();
            res.put("shared", true);
            callbackContext.success(res);
        } catch (Exception e) {
            callbackContext.error("打开系统分享失败: " + e.getMessage());
        }
    }

    private void doVibrate(long durationMs) {
        try {
            Context context = cordova.getActivity().getApplicationContext();
            Vibrator vibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
            if (vibrator == null || !vibrator.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createOneShot(durationMs, VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                vibrator.vibrate(durationMs);
            }
        } catch (Exception ignored) {
        }
    }

    private void httpPostJson(final JSONObject opts, final CallbackContext callbackContext) {
        cordova.getThreadPool().execute(new Runnable() {
            @Override
            public void run() {
                HttpURLConnection conn = null;
                try {
                    String urlStr = opts.optString("url", "");
                    String bodyStr = opts.optString("body", "{}");
                    int timeoutMs = opts.optInt("timeoutMs", 90000);
                    JSONObject headers = opts.optJSONObject("headers");

                    URL url = new URL(urlStr);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setConnectTimeout(Math.min(timeoutMs, 30000));
                    conn.setReadTimeout(timeoutMs);
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");

                    if (headers != null) {
                        Iterator<String> keys = headers.keys();
                        while (keys.hasNext()) {
                            String key = keys.next();
                            conn.setRequestProperty(key, headers.optString(key, ""));
                        }
                    }

                    byte[] payload = bodyStr.getBytes(StandardCharsets.UTF_8);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(payload);
                        os.flush();
                    }

                    int status = conn.getResponseCode();
                    InputStream stream = status >= 200 && status < 400
                            ? conn.getInputStream()
                            : conn.getErrorStream();
                    StringBuilder sb = new StringBuilder();
                    if (stream != null) {
                        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                            String line;
                            while ((line = reader.readLine()) != null) {
                                sb.append(line).append('\n');
                            }
                        }
                    }

                    JSONObject res = new JSONObject();
                    res.put("status", status);
                    res.put("body", sb.toString().trim());
                    callbackContext.success(res);
                } catch (Exception e) {
                    callbackContext.error("网络请求失败: " + e.getMessage());
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }
        });
    }

    public static void ensureNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "作业截止提醒",
                    NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("云小铃本地作业截止倒计时与系统提醒通知");
            channel.enableVibration(true);
            nm.createNotificationChannel(channel);
        }
    }

    @Override
    public void onRequestPermissionResult(int requestCode, String[] permissions, int[] grantResults) throws JSONException {
        boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (requestCode == REQ_CODE_PERM_NOTIFICATION && pendingNotifyCallback != null) {
            CallbackContext cb = pendingNotifyCallback;
            String action = pendingNotifyAction;
            JSONObject opts = pendingNotifyOptions;
            pendingNotifyCallback = null;
            pendingNotifyAction = null;
            pendingNotifyOptions = null;
            if (granted) {
                runNotificationAction(action, opts, cb);
            } else {
                cb.error("未授予系统通知权限，可在手机设置中开启通知");
            }
        } else if (requestCode == REQ_CODE_PERM_AUDIO && pendingSpeechCallback != null) {
            CallbackContext cb = pendingSpeechCallback;
            JSONObject opts = pendingSpeechOptions;
            pendingSpeechCallback = null;
            pendingSpeechOptions = null;
            if (granted) {
                launchSpeechRecognizer(opts, cb);
            } else {
                cb.error("未授予麦克风权限，可改用文字输入");
            }
        }
    }

    @Override
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_CODE_SPEECH && pendingSpeechCallback != null) {
            CallbackContext cb = pendingSpeechCallback;
            pendingSpeechCallback = null;
            if (resultCode == Activity.RESULT_OK && data != null) {
                ArrayList<String> matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                String text = (matches != null && !matches.isEmpty()) ? matches.get(0) : "";
                if (text != null && !text.trim().isEmpty()) {
                    try {
                        JSONObject res = new JSONObject();
                        res.put("text", text.trim());
                        cb.success(res);
                    } catch (JSONException e) {
                        cb.error("解析语音结果失败");
                    }
                } else {
                    cb.error("未识别到有效语音内容，请重试");
                }
            } else {
                cb.error("语音输入已取消");
            }
        }
    }
}
