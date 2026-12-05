/** @description 按应用模式控制课程协作页面的加载。 */
import { onShow } from '@dcloudio/uni-app';
import { useAppMode } from '../stores/appMode';
import { usePage } from '../composables/usePage';

/** 等待模式刷新后再加载完整版页面，避免按过期模式发起请求。 */
export function useFullPage(load: () => Promise<void>, canRefresh = () => true) {
  const appMode = useAppMode();
  let modeRequest: Promise<void> | undefined;
  onShow(() => {
    modeRequest = appMode.refresh();
  });
  return usePage(
    async () => {
      await modeRequest;
      if (appMode.fullMode) await load();
    },
    true,
    { autoRefresh: () => appMode.fullMode && canRefresh() },
  );
}
