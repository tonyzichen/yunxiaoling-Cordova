/** @description 封装 cordova-plugin-device 与 cordova-plugin-network-information（状态栏由 cordova-android 15 内置 SystemBar + config.xml 管理）。 */
import { getCordovaPlatform, isCordovaRuntime, waitForCordovaReady } from './cordovaReady';

export interface DeviceRuntimeInfo {
  isCordova: boolean;
  platform: string;
  model: string;
  osVersion: string;
  manufacturer: string;
  networkType: string;
  online: boolean;
}

export function isNetworkOnline(): boolean {
  if (typeof navigator !== 'undefined' && navigator.connection?.type) {
    const none = (typeof window !== 'undefined' && window.Connection?.NONE) || 'none';
    return navigator.connection.type !== none;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
}

export async function getDeviceRuntimeInfo(): Promise<DeviceRuntimeInfo> {
  await waitForCordovaReady();
  const dev = typeof window !== 'undefined' ? window.device : undefined;
  const connType =
    (typeof navigator !== 'undefined' && navigator.connection?.type) ||
    (isNetworkOnline() ? 'online' : 'none');

  return {
    isCordova: isCordovaRuntime(),
    platform: dev?.platform || (isCordovaRuntime() ? getCordovaPlatform() : 'Browser Preview'),
    model: dev?.model || (typeof navigator !== 'undefined' ? navigator.platform || 'Web' : 'Node'),
    osVersion: dev?.version || '-',
    manufacturer: dev?.manufacturer || '-',
    networkType: connType,
    online: isNetworkOnline(),
  };
}
