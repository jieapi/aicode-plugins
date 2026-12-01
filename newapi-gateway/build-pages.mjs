import { build } from 'vite';
import vue from '@vitejs/plugin-vue';
import { resolve } from 'node:path';

// 页面：src/pages/*.html → dist/pages/，Vue 复用宿主 window.Vue（不打进产物）。
await build({
  configFile: false,
  root: resolve('src/pages'),
  plugins: [vue()],
  base: './',
  build: {
    outDir: resolve('dist/pages'),
    emptyOutDir: true,
    target: 'es2020',
    rollupOptions: {
      input: { config: resolve('src/pages/config.html') },
      external: ['vue'],
      output: {
        format: 'iife',
        globals: { vue: 'Vue' },
        entryFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name].[ext]'
      }
    }
  }
});
