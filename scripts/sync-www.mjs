import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const srcDist = resolve(root, 'frontend/dist/build/h5');
const targetWww = resolve(root, 'www');
const sqlDist = resolve(root, 'frontend/node_modules/sql.js/dist');

if (!existsSync(srcDist)) {
  console.error('Missing frontend build output:', srcDist);
  process.exit(1);
}

rmSync(targetWww, { recursive: true, force: true });
mkdirSync(targetWww, { recursive: true });
cpSync(srcDist, targetWww, { recursive: true });

mkdirSync(resolve(targetWww, 'static/wasm'), { recursive: true });
for (const file of ['sql-wasm.wasm', 'sql-wasm-browser.wasm']) {
  const src = resolve(sqlDist, file);
  if (existsSync(src)) {
    cpSync(src, resolve(targetWww, 'static/wasm', file));
  }
}

console.log('Synced H5 build output to Cordova www/:', targetWww);
