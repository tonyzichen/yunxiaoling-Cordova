package edu.ynu.yunxiaoling.plugin;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 监听设备开机完成广播，自动恢复重启前已排期的作业截止系统提醒。
 */
public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) {
            return;
        }
        ReminderStore.rescheduleAll(context);
    }
}
