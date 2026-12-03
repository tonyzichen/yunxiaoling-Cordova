import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const distDir = resolve(root, 'node_modules/sql.js/dist');
const dstDir = resolve(root, 'src/static/wasm');

mkdirSync(dstDir, { recursive: true });
for (const file of ['sql-wasm.wasm', 'sql-wasm-browser.wasm']) {
  const src = resolve(distDir, file);
  if (existsSync(src)) {
    cpSync(src, resolve(dstDir, file));
  }
}
