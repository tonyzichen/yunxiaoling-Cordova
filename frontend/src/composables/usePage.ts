/** @description 封装页面刷新、操作反馈及导航。 */
import { ref, onUnmounted } from 'vue';
import { onShow, onHide, onPullDownRefresh } from '@dcloudio/uni-app';
import { token } from '../api/client';
import { queueAssignmentNavigation, takeAssignmentNavigation } from './assignmentNavigation';
interface PageOptions {
  autoRefresh?: boolean | (() => boolean);
  refreshOnShow?: boolean;
}

/** 协调页面加载、后台刷新和手动重试。 */
export function usePage(load: () => Promise<void>, auth = true, options: PageOptions = {}) {
  const loading = ref(true),
    error = ref('');
  let loaded = false;
  let loadedToken: string | undefined;
  let running: Promise<void> | undefined;
  let manualQueued = false;
  let active = false;

  async function loadPage(background: boolean) {
    if (auth && !token()) {
      loading.value = false;
      error.value = '';
      uni.stopPullDownRefresh();
      return;
    }
    const currentToken = token();
    const silent = background && loaded && loadedToken === currentToken;
    if (!silent) {
      loading.value = true;
      error.value = '';
    }
    try {
      await load();
      loaded = true;
      loadedToken = currentToken;
      error.value = '';
    } catch (e) {
      // 后台刷新失败时保留上次成功的页面内容。
      if (!silent) error.value = e instanceof Error ? e.message : '加载失败，请重试';
    } finally {
      loading.value = false;
      uni.stopPullDownRefresh();
    }
  }

  function run(background: boolean): Promise<void> {
    if (running) {
      // 手动重试或筛选变更不能被正在进行的后台刷新吞掉。
      if (!background) manualQueued = true;
      return running;
    }
    running = (async () => {
      do {
        manualQueued = false;
        await loadPage(background);
        background = false;
      } while (manualQueued);
    })().finally(() => (running = undefined));
    return running;
  }
  const refresh = () => run(false);
  onHide(() => (active = false));
  onShow(() => {
    active = true;
    if (!loaded || options.refreshOnShow !== false) return run(loaded);
  });
  const tick = () => {
    const allowed =
      typeof options.autoRefresh === 'function'
        ? options.autoRefresh()
        : options.autoRefresh !== false;
    if (active && allowed) return run(true);
  };
  uni.$on('deadline-tick', tick);
  uni.$on('business-refresh', tick);
  onUnmounted(() => {
    uni.$off('deadline-tick', tick);
    uni.$off('business-refresh', tick);
  });
  onPullDownRefresh(refresh);
  return { loading, error, refresh };
}
/** 串行执行操作，并统一展示失败原因。 */
export function useAction() {
  const busy = ref(false);
  async function act<T>(fn: () => Promise<T>): Promise<T | undefined> {
    if (busy.value) return;
    busy.value = true;
    try {
      return await fn();
    } catch (e) {
      uni.showModal({
        title: '操作未完成',
        content: e instanceof Error ? e.message : '请稍后重试',
        showCancel: false,
      });
      return undefined;
    } finally {
      busy.value = false;
    }
  }
  return { busy, act };
}
/** 展示确认弹窗；取消或弹窗失败时返回 false。 */
export function confirm(content: string, title = '请确认'): Promise<boolean> {
  return new Promise((resolve) =>
    uni.showModal({
      title,
      content,
      success: (r) => resolve(r.confirm),
      fail: () => resolve(false),
    }),
  );
}
const tabs = [
  '/pages/home/index',
  '/pages/assignment/list',
  '/pages/course/list',
  '/pages/profile/index',
];
let loginPromptOpen = false;
/** 未登录时提示登录，并阻止重复弹窗。 */
export function requireLogin() {
  if (token()) return true;
  if (loginPromptOpen) return false;
  loginPromptOpen = true;
  uni.showModal({
    title: '请先登录',
    content: '请登录后再执行此操作。',
    confirmText: '去登录',
    cancelText: '取消',
    success: (result) => {
      if (result.confirm) go('/pages/auth/login');
    },
    complete: () => (loginPromptOpen = false),
  });
  return false;
}

/** 按 tab 页或普通页面选择导航方式。 */
export function go(url: string) {
  if (url.split('?')[0] === '/pages/ai/index')
    url = url.replace('/pages/ai/index', '/pages-ai/assistant');
  const [path, query] = url.split('?');
  if (tabs.includes(path)) {
    // switchTab 不能携带查询参数，作业列表通过临时队列接收导航参数。
    if (path === '/pages/assignment/list') queueAssignmentNavigation(query || '');
    uni.switchTab({
      url: path,
      fail: () => {
        if (path === '/pages/assignment/list') takeAssignmentNavigation();
        uni.showToast({ title: '页面暂时无法打开，请重试', icon: 'none' });
      },
    });
  } else if (!navigating) {
    navigating = true;
    uni.navigateTo({ url, fail: navigationFailed, complete: finishNavigation });
  }
}

let navigating = false;
function finishNavigation() {
  navigating = false;
}
function navigationFailed() {
  uni.showToast({ title: '页面暂时无法打开，请重试', icon: 'none' });
}

/** 复用栈内同一作业的详情，独立进入流程时替换当前页。 */
export function returnToAssignment(id: string, reminder?: 'saved') {
  if (navigating) return;
  navigating = true;
  const url = '/pages/assignment/detail?id=' + encodeURIComponent(id) +
    (reminder ? '&reminder=' + reminder : '');
  const pages = getCurrentPages();
  const distance = pages.slice(0, -1).reverse().findIndex((page) => {
    const entry = page as typeof page & { options?: { id?: string }; $page?: { fullPath?: string } };
    const pageId = entry.options?.id ??
      entry.$page?.fullPath?.split('?')[1]?.split('&').find((part) => part.startsWith('id='))?.slice(3);
    return page.route === 'pages/assignment/detail' && (pageId === id || pageId === encodeURIComponent(id));
  });
  const replace = () => uni.redirectTo({ url, fail: navigationFailed, complete: finishNavigation });
  if (distance < 0) {
    replace();
    return;
  }
  uni.navigateBack({
    delta: distance + 1,
    success: finishNavigation,
    fail: replace,
  });
}
export { stamp, dateKey } from '../utils/time';
