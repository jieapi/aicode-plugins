import { access, mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'vite';
import vue from '@vitejs/plugin-vue';

const PAGE_SOURCE_DIR = 'src/pages';
const PAGE_OUTPUT_DIR = 'dist/pages';
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_ASSET_FILE_BYTES = 32 * 1024 * 1024;

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function collectOutputFiles(dir) {
  const result = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...await collectOutputFiles(fullPath));
    else if (entry.isFile()) result.push(fullPath);
  }
  return result;
}

export async function buildPluginPages(dir, options) {
  const sourceDir = path.join(dir, PAGE_SOURCE_DIR);
  let entries;
  try {
    entries = await readdir(sourceDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const pages = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.html')) continue;
    const vueSource = path.join(sourceDir, path.basename(entry.name, '.html') + '.vue');
    if (!(await exists(vueSource))) {
      throw new Error(`页面 ${entry.name} 缺少同名 .vue 源码`);
    }
    pages.push({ name: entry.name, source: path.join(sourceDir, entry.name) });
  }
  if (pages.length === 0) return [];

  const outputDir = path.join(dir, PAGE_OUTPUT_DIR);
  await rm(outputDir, { recursive: true, force: true });
  await mkdir(outputDir, { recursive: true });

  await build({
    configFile: false,
    root: sourceDir,
    base: './',
    publicDir: false,
    logLevel: 'error',
    plugins: [vue()],
    build: {
      outDir: outputDir,
      emptyOutDir: true,
      target: 'es2018',
      minify: options.minify === true ? 'esbuild' : false,
      rollupOptions: {
        input: Object.fromEntries(
          pages.map((page) => [path.basename(page.name, '.html'), page.source])
        )
      }
    }
  });

  let totalBytes = 0;
  for (const file of await collectOutputFiles(outputDir)) {
    const info = await stat(file);
    totalBytes += info.size;
    const limit = file.endsWith('.html') || file.endsWith('.htm') ? MAX_HTML_BYTES : MAX_ASSET_FILE_BYTES;
    if (info.size > limit) {
      throw new Error(`页面文件超过大小限制: ${path.relative(dir, file)} (${info.size} bytes)`);
    }
  }

  const results = [];
  for (const page of pages) {
    const outputPath = path.join(outputDir, page.name);
    const info = await stat(outputPath);
    results.push({ source: page.source, output: outputPath, size: info.size, totalBytes });
  }
  return results;
}
