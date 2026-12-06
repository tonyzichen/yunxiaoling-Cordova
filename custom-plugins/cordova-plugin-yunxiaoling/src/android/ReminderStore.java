package edu.ynu.yunxiaoling.plugin;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONObject;

import java.util.Map;

/**
 * 持久化管理本地作业提醒：
 * 1. 为每条提醒分配唯一自增整型 requestCode，避免 String.hashCode() 碰撞与负数溢出；
 * 2. 将已排期提醒持久化至 SharedPreferences，供设备重启后 BootReceiver 全量恢复；
 * 3. 在权限允许时优先使用精确闹钟（setExactAndAllowWhileIdle），未授权时安全降级。
 */
public final class ReminderStore {

    private static final String PREF_NAME = "yunxiaoling_reminders_v1";
    private static final String KEY_NEXT_ID = "__next_request_code__";
    private static final String PREFIX_ID_MAP = "idmap::";
    private static final String PREFIX_PAYLOAD = "rem::";

    private ReminderStore() {}

    public static final class ScheduleOutcome {
        public final boolean scheduled;
        public final boolean exact;
        public final int requestCode;

        public ScheduleOutcome(boolean scheduled, boolean exact, int requestCode) {
            this.scheduled = scheduled;
            this.exact = exact;
            this.requestCode = requestCode;
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
    }

    /** 为业务提醒 ID 分配稳定唯一的正整数 requestCode。 */
    public static synchronized int getOrCreateRequestCode(Context context, String id) {
        SharedPreferences sp = prefs(context);
        String mapKey = PREFIX_ID_MAP + id;
        int existing = sp.getInt(mapKey, -1);
        if (existing > 0) return existing;

        int next = sp.getInt(KEY_NEXT_ID, 1000);
        if (next <= 0 || next >= Integer.MAX_VALUE - 10) {
            next = 1000;
        }
        sp.edit()
                .putInt(mapKey, next)
                .putInt(KEY_NEXT_ID, next + 1)
                .apply();
        return next;
    }

    private static PendingIntent buildPendingIntent(
            Context context,
            int requestCode,
            String reminderId,
            String title,
            String body,
            String assignmentId,
            boolean vibrate
    ) {
        Intent intent = new Intent(context, ReminderAlarmReceiver.class);
        intent.putExtra("notificationId", requestCode);
        intent.putExtra("reminderId", reminderId);
        intent.putExtra("title", title);
        intent.putExtra("body", body);
        intent.putExtra("assignmentId", assignmentId);
        intent.putExtra("vibrate", vibrate);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(context, requestCode, intent, flags);
    }

    /** 注册系统闹钟并写入持久化存储。 */
    public static ScheduleOutcome scheduleAndPersist(
            Context context,
            String id,
            String title,
            String body,
            long triggerAtMs,
            String assignmentId,
            boolean vibrate
    ) {
        Context appCtx = context.getApplicationContext();
        if (triggerAtMs <= System.currentTimeMillis()) {
            cancelAndRemove(appCtx, id);
            return new ScheduleOutcome(false, false, -1);
        }

        int requestCode = getOrCreateRequestCode(appCtx, id);
        boolean exact = scheduleAlarmInternal(appCtx, requestCode, id, title, body, triggerAtMs, assignmentId, vibrate);

        try {
            JSONObject payload = new JSONObject();
            payload.put("id", id);
            payload.put("requestCode", requestCode);
            payload.put("title", title);
            payload.put("body", body);
            payload.put("triggerAtMs", triggerAtMs);
            payload.put("assignmentId", assignmentId);
            payload.put("vibrate", vibrate);
            prefs(appCtx).edit().putString(PREFIX_PAYLOAD + id, payload.toString()).apply();
        } catch (Exception ignored) {
        }

        return new ScheduleOutcome(true, exact, requestCode);
    }

    private static boolean scheduleAlarmInternal(
            Context context,
            int requestCode,
            String id,
            String title,
            String body,
            long triggerAtMs,
            String assignmentId,
            boolean vibrate
    ) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) return false;

        PendingIntent pendingIntent = buildPendingIntent(
                context, requestCode, id, title, body, assignmentId, vibrate
        );

        boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S
                || alarmManager.canScheduleExactAlarms();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            if (canExact) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pendingIntent);
                return true;
            } else {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pendingIntent);
                return false;
            }
        } else {
            alarmManager.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, pendingIntent);
            return true;
        }
    }

    /** 取消闹钟、清除已弹出通知并从持久化存储移除。 */
    public static synchronized void cancelAndRemove(Context context, String id) {
        if (id == null || id.isEmpty()) return;
        Context appCtx = context.getApplicationContext();
        SharedPreferences sp = prefs(appCtx);
        int requestCode = sp.getInt(PREFIX_ID_MAP + id, -1);

        if (requestCode > 0) {
            Intent intent = new Intent(appCtx, ReminderAlarmReceiver.class);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pendingIntent = PendingIntent.getBroadcast(appCtx, requestCode, intent, flags);
            AlarmManager alarmManager = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
            if (alarmManager != null) {
                alarmManager.cancel(pendingIntent);
            }
            NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(requestCode);
            }
        }

        sp.edit()
                .remove(PREFIX_PAYLOAD + id)
                .remove(PREFIX_ID_MAP + id)
                .apply();
    }

    /** 通知触发后仅清理待恢复负载，保留 id→requestCode 映射以便后续完成/删作业时能从通知栏清除。 */
    public static void removePersistedOnly(Context context, String id) {
        if (id == null || id.isEmpty()) return;
        prefs(context).edit()
                .remove(PREFIX_PAYLOAD + id)
                .apply();
    }

    /** 设备重启后由 BootReceiver 调用，全量重排所有尚未过期的提醒。 */
    public static void rescheduleAll(Context context) {
        Context appCtx = context.getApplicationContext();
        SharedPreferences sp = prefs(appCtx);
        Map<String, ?> all = sp.getAll();
        long now = System.currentTimeMillis();

        for (Map.Entry<String, ?> entry : all.entrySet()) {
            String key = entry.getKey();
            if (key == null || !key.startsWith(PREFIX_PAYLOAD)) continue;
            Object val = entry.getValue();
            if (!(val instanceof String)) continue;
            try {
                JSONObject obj = new JSONObject((String) val);
                String id = obj.optString("id", "");
                long triggerAtMs = obj.optLong("triggerAtMs", 0L);
                if (id.isEmpty() || triggerAtMs <= now) {
                    removePersistedOnly(appCtx, id);
                    continue;
                }
                int requestCode = obj.optInt("requestCode", -1);
                if (requestCode <= 0) {
                    requestCode = getOrCreateRequestCode(appCtx, id);
                }
                scheduleAlarmInternal(
                        appCtx,
                        requestCode,
                        id,
                        obj.optString("title", "云小铃作业截止提醒"),
                        obj.optString("body", "你有一项待完成作业即将截止，请及时处理。"),
                        triggerAtMs,
                        obj.optString("assignmentId", ""),
                        obj.optBoolean("vibrate", true)
                );
            } catch (Exception ignored) {
            }
        }
    }
}
