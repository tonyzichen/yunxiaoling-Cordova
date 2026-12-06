package edu.ynu.yunxiaoling.plugin;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;

/**
 * 接收 AlarmManager 触发的定时广播，弹出 Android 系统状态栏作业截止通知。
 */
public class ReminderAlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        YunXiaoLingPlugin.ensureNotificationChannel(context);

        int notificationId = intent.getIntExtra("notificationId", (int) (System.currentTimeMillis() % 100000));
        String reminderId = intent.getStringExtra("reminderId");
        String title = intent.getStringExtra("title");
        String body = intent.getStringExtra("body");
        boolean vibrate = intent.getBooleanExtra("vibrate", true);

        if (reminderId != null && !reminderId.isEmpty()) {
            ReminderStore.removePersistedOnly(context, reminderId);
        }

        if (title == null || title.isEmpty()) {
            title = "云小铃作业截止提醒";
        }
        if (body == null || body.isEmpty()) {
            body = "你有一项待完成作业即将截止，请尽快检查提交。";
        }

        Intent launchIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = launchIntent != null
                ? PendingIntent.getActivity(context, notificationId, launchIntent, flags)
                : null;

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, YunXiaoLingPlugin.CHANNEL_ID)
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
            nm.notify(notificationId, builder.build());
        }

        if (vibrate) {
            try {
                Vibrator vibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
                if (vibrator != null && vibrator.hasVibrator()) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vibrator.vibrate(VibrationEffect.createOneShot(200L, VibrationEffect.DEFAULT_AMPLITUDE));
                    } else {
                        vibrator.vibrate(200L);
                    }
                }
            } catch (Exception ignored) {
            }
        }
    }
}
