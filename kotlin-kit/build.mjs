import { build, context } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { existsSync, watch } from 'node:fs';
import path from 'node:path';
import { buildPluginPages } from './build-pages.mjs';

const args = new Set(process.argv.slice(2));
// 默认压缩产物；调试需要可读代码时传 --no-minify。
const minify = !args.has('--no-minify');
const manifest = JSON.parse(await readFile('plugin.json', 'utf8'));
const entry = manifest?.runtime?.entry;
const outfile = entry ? path.resolve(entry) : null;

if (outfile && !outfile.startsWith(process.cwd() + path.sep)) {
  throw new Error(`runtime.entry 不能指向项目目录外: ${entry}`);
}

const options = outfile
  ? {
      entryPoints: ['src/index.ts'],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node12',
      minify,
      sourcemap: false,
      legalComments: 'none',
      logLevel: 'warning'
    }
  : null;

async function buildRuntime() {
  if (!options) return;
  await build(options);
  console.log(`构建完成 -> ${path.relative(process.cwd(), outfile)}`);
}

async function buildPages() {
  if (process.env.AICODE_SKIP_PAGE_BUILD === '1') return;
  const pages = await buildPluginPages(process.cwd(), { minify });
  for (const page of pages) {
    const kib = (page.size / 1024).toFixed(1);
    const totalKib = (page.totalBytes / 1024).toFixed(1);
    console.log(`构建页面 -> ${path.relative(process.cwd(), page.output)} (HTML ${kib} KiB / 含资源共 ${totalKib} KiB)`);
  }
}

if (args.has('--watch')) {
  if (options) {
    const ctx = await context(options);
    await ctx.watch();
  }
  await buildPages();

  const pagesDir = path.join(process.cwd(), 'src/pages');
  let timer;
  const rebuild = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      buildPages().catch((error) => console.error(`页面构建失败: ${error.message}`));
    }, 150);
  };
  if (existsSync(pagesDir) && process.env.AICODE_SKIP_PAGE_BUILD !== '1') {
    try {
      watch(pagesDir, { recursive: true }, rebuild);
    } catch {
      watch(pagesDir, rebuild);
    }
  }
  console.log('正在监听 src/ 与 src/pages/，按 Ctrl+C 退出');
} else {
  await buildRuntime();
  await buildPages();
}
