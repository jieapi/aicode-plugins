import { createApp } from 'vue';

import App from './config.vue';

const app = createApp(App);
const ui = (window as unknown as { AicodeUI?: { install: (app: unknown) => void } }).AicodeUI;
if (ui) app.use(ui);
app.mount('#app');
