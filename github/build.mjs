import { buildPluginPages } from './build-pages.mjs';
import { watch } from 'node:fs';
import path from 'node:path';

const args = new Set(process.argv.slice(2));

async function buildPages() {
  const pages = await buildPluginPages(process.cwd(), { minify: args.has('--minify') });
  for (const page of pages) {
    const kib = (page.size / 1024).toFixed(1);
    console.log(`构建页面 -> ${path.relative(process.cwd(), page.output)} (${kib} KiB)`);
  }
}

await buildPages();

if (args.has('--watch')) {
  const pagesDir = path.join(process.cwd(), 'src/pages');
  let timer;
  watch(pagesDir, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      buildPages().catch((error) => console.error(`页面构建失败: ${error.message}`));
    }, 150);
  });
  console.log('正在监听 src/pages/，按 Ctrl+C 退出');
}
