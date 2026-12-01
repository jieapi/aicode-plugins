/// <reference types="vite/client" />
import '@jieapi/plugin-sdk/page';
import '@jieapi/plugin-sdk/page/vue';

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<{}, {}, any>;
  export default component;
}

interface Window {
  AicodeUI?: any;
  Vue?: any;
  aicode: any;
}
