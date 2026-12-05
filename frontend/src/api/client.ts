/** @description 统一本地数据请求门面：全部读写走 Cordova SQLite 与用户自填 API Key 直连大模型，无远端业务后端。 */
import { invalidateCredentials, token } from '../session/credentials';
import { dispatchLocalRequest } from '../services/router';
import { storeLocalImage } from '../services/aiDirectService';
import { ApiError } from './error';

export { token } from '../session/credentials';
export { ApiError } from './error';

const PUBLIC_PATHS = new Set(['/auth/login', '/auth/register', '/auth/demo-login']);

export async function request<T>(
  path: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET',
  data?: unknown,
  _key?: string,
): Promise<T> {
  const requiresSession = !PUBLIC_PATHS.has(path.split('?')[0]);
  const requestToken = requiresSession ? token() : '';
  try {
    const result = await dispatchLocalRequest<T>(path, method, requestToken, data);
    if (requiresSession && requestToken !== token()) {
      throw new ApiError('UNAUTHENTICATED', '登录状态已变更');
    }
    return result;
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.code === 'UNAUTHENTICATED' && requestToken && requestToken === token()) {
        invalidateCredentials('EXPIRED');
      }
      throw err;
    }
    throw new ApiError('LOCAL_ERROR', err instanceof Error ? err.message : '操作失败，请重试');
  }
}

export const get = <T>(path: string) => request<T>(path);
export const post = <T>(path: string, data: unknown = {}, key?: string) =>
  request<T>(path, 'POST', data, key);
export const put = <T>(path: string, data: unknown) => request<T>(path, 'PUT', data);
export const del = <T>(path: string, data: unknown = {}) => request<T>(path, 'DELETE', data);

/** 编码非空查询参数。 */
export function query(values: Record<string, unknown>) {
  return Object.entries(values)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(String(v)))
    .join('&');
}

/** 暂存用户选取或拍摄的图片（Base64 Data URL），返回本地 imageId 供视觉模型读取。 */
export async function uploadImage(dataUrl: string): Promise<{ imageId: string }> {
  if (!dataUrl) throw new ApiError('INVALID_INPUT', '请先选择图片');
  return storeLocalImage(dataUrl);
}

/** 生成幂等键。 */
export function idempotencyKey() {
  return Date.now().toString(36) + '_' + Math.random().toString(36).slice(2);
}
