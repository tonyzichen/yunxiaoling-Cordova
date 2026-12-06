/** @description 封装 cordova-plugin-camera（拍照/相册）与浏览器文件选择器回退。 */
import { waitForCordovaReady } from './cordovaReady';

export type ImageSourceMode = 'camera' | 'album' | 'ask';

function compressDataUrl(dataUrl: string, maxDimension = 1600, quality = 0.84): Promise<string> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined' || typeof document === 'undefined') {
      resolve(dataUrl);
      return;
    }
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
      if (scale >= 1 && dataUrl.length < 2 * 1024 * 1024) {
        resolve(dataUrl);
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function chooseSourceMode(): Promise<'camera' | 'album'> {
  return new Promise((resolve, reject) => {
    uni.showActionSheet({
      itemList: ['拍照识别', '从相册选择图片'],
      success: (res) => resolve(res.tapIndex === 0 ? 'camera' : 'album'),
      fail: () => reject(new Error('已取消选择图片')),
    });
  });
}

function pickViaCordovaCamera(mode: 'camera' | 'album'): Promise<string> {
  return new Promise((resolve, reject) => {
    const cam = navigator.camera;
    if (!cam) {
      reject(new Error('CAMERA_UNAVAILABLE'));
      return;
    }
    const sourceType =
      mode === 'camera'
        ? cam.PictureSourceType?.CAMERA ?? 1
        : cam.PictureSourceType?.PHOTOLIBRARY ?? 0;
    cam.getPicture(
      async (base64) => {
        const dataUrl = base64.startsWith('data:') ? base64 : `data:image/jpeg;base64,${base64}`;
        resolve(await compressDataUrl(dataUrl));
      },
      (err) => reject(new Error(typeof err === 'string' && err ? err : '已取消选择图片')),
      {
        quality: 82,
        destinationType: cam.DestinationType?.DATA_URL ?? 0,
        sourceType,
        encodingType: cam.EncodingType?.JPEG ?? 0,
        targetWidth: 1600,
        targetHeight: 1600,
        correctOrientation: true,
      },
    );
  });
}

function pickViaBrowserFileInput(): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('当前环境不支持选择图片'));
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.display = 'none';
    document.body.appendChild(input);

    const cleanup = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
    };

    input.onchange = () => {
      const file = input.files?.[0];
      cleanup();
      if (!file) {
        reject(new Error('已取消选择图片'));
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        reject(new Error('图片过大，请选择不超过 10MB 的图片'));
        return;
      }
      const reader = new FileReader();
      reader.onload = async () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        if (!result) {
          reject(new Error('读取图片失败'));
          return;
        }
        resolve(await compressDataUrl(result));
      };
      reader.onerror = () => reject(new Error('读取图片失败，请重新选择'));
      reader.readAsDataURL(file);
    };
    input.click();
  });
}

/** 选取或拍摄图片并返回可用于预览和视觉模型请求的 Base64 Data URL。 */
export async function pickImageAsDataUrl(mode: ImageSourceMode = 'ask'): Promise<string> {
  await waitForCordovaReady();
  if (typeof navigator !== 'undefined' && navigator.camera && window.cordova?.platformId === 'android') {
    const chosen = mode === 'ask' ? await chooseSourceMode() : mode;
    return pickViaCordovaCamera(chosen);
  }
  return pickViaBrowserFileInput();
}
