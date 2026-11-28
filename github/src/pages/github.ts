import { createApp } from 'vue';
import App from './github.vue';
import '../styles.css';

const app = createApp(App);
const ui = window.AicodeUI;
if (ui) app.use(ui as never);
app.mount('#app');
