import { clearLanding, landingUrl, pendingLanding } from '../utils/shareLanding';
import type { Invalidation } from './credentials';

const home = '/pages/home/index';
const login = '/pages/auth/login';
let resumePath = '';

export function navigateAfterInvalidation(reason: Invalidation) {
  if (reason === 'LOGOUT') {
    resumePath = '';
    clearLanding();
    return;
  }
  if (reason === 'DISABLED') {
    resumePath = '';
    clearLanding();
    uni.reLaunch({ url: home });
    return;
  }
  const pages = getCurrentPages();
  const page = pages[pages.length - 1];
  if (!page) {
    uni.reLaunch({ url: login });
    return;
  }
  if ('/' + page.route === login) return;
  const entry = page as typeof page & { options?: Record<string, string>; $page?: { fullPath?: string } };
  const query = Object.entries(entry.options || {})
    .map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(value))
    .join('&');
  resumePath = entry.$page?.fullPath || '/' + page.route + (query ? '?' + query : '');
  uni.reLaunch({ url: login });
}

export function afterLogin(sameAccount: boolean) {
  const intent = pendingLanding();
  const url = intent ? landingUrl(intent) : sameAccount && resumePath ? resumePath : home;
  resumePath = '';
  uni.reLaunch({ url, fail: () => uni.reLaunch({ url: home }) });
}
