import { createApp } from 'vue';
import { AicodeUI } from '@jieapi/plugin-sdk/ui';
import '@jieapi/plugin-sdk/ui.css';
import './styles/tokens.css';
import './styles/controls.css';
import './styles/lists.css';
import App from './index.vue';

createApp(App).use(AicodeUI).mount('#app');
