import { build } from 'esbuild';

// 运行时：src/index.ts → dist/main.js，单文件 CommonJS，依赖被打进产物。
await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/main.js',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  sourcemap: false,
  logLevel: 'info'
});
