import { defineConfig } from 'vite';
import uni from '@dcloudio/vite-plugin-uni';
import { bundledWotIcons } from './build/wot-icons';

export default defineConfig({
  base: './',
  plugins: [bundledWotIcons(), uni()],
  optimizeDeps: {
    exclude: ['sql.js'],
  },
});
