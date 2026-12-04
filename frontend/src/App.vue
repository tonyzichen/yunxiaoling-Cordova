<script setup lang="ts">
import { onLaunch, onShow, onHide } from '@dcloudio/uni-app';
import { useSession } from './stores/session';
import { navigateAfterInvalidation } from './session/navigation';
import { waitForCordovaReady } from './native/cordovaReady';
import { getDb } from './db/sqlite';

let timer: ReturnType<typeof setInterval> | undefined;

onLaunch(() => {
  uni.$on('session-cleared', navigateAfterInvalidation);
  void waitForCordovaReady().then(async () => {
    await getDb().catch(() => {});
    const session = useSession();
    if (session.user?.id) {
      const { syncAllNativeReminders } = await import('./services/notificationService');
      await syncAllNativeReminders(session.user.id).catch(() => {});
    }
  });
});

onShow(() => {
  const session = useSession();
  session.expireIfNeeded();
  session.refreshUnread();
  if (timer) clearInterval(timer);
  timer = setInterval(() => {
    session.expireIfNeeded();
    session.refreshUnread();
    uni.$emit('deadline-tick');
  }, 30000);
});

onHide(() => {
  if (timer) clearInterval(timer);
  timer = undefined;
});
</script>
<style lang="scss">
@import './design.scss';
</style>
