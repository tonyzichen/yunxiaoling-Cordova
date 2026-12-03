import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';

// Wot v1 defaults to a CDN font in mini programs. Inline its matching bundled
// font so all internal icons also work without a network font request.
export function bundledWotIcons(): Plugin {
  const require = createRequire(import.meta.url);
  const iconDirectory = dirname(require.resolve('wot-design-uni/components/wd-icon/wd-icon.vue'));
  const font = readFileSync(join(iconDirectory, 'wd-icons.ttf')).toString('base64');
  const stylesheet = readFileSync(join(iconDirectory, 'index.scss'), 'utf8').replace(
    /@font-face\s*\{[^}]*https:\/\/at\.alicdn\.com[^}]*\}/,
    `@font-face {
      font-family: 'wd-icons';
      src: url('data:font/ttf;base64,${font}') format('truetype');
      font-weight: normal;
      font-style: normal;
    }`,
  );
  if (!stylesheet.includes('data:font/ttf;base64,')) {
    throw new Error('Wot 图标字体结构已变化，请检查本地字体打包配置');
  }
  return {
    name: 'yunxiaoling-bundled-wot-icons',
    enforce: 'pre',
    transform(source, id) {
      if (!id.replace(/\\/g, '/').endsWith('/wot-design-uni/components/wd-icon/wd-icon.vue')) {
        return;
      }
      const styleImport = /@import\s+['"]\.\/index\.scss['"]\s*;/;
      if (!styleImport.test(source)) {
        throw new Error('Wot 图标组件结构已变化，请检查本地字体打包配置');
      }
      return { code: source.replace(styleImport, () => stylesheet), map: null };
    },
  };
}
