/// <reference types="vite/client" />
declare module 'sql.js';
declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent;
  export default component;
}
