#!/usr/bin/env node

import { access, copyFile, mkdir, readFile, rm, stat } from 'node:fs/promises';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = path.join(ROOT, 'dist');
const MAX_RUNTIME_BYTES = 512 * 1024;
const MAX_PAGE_BYTES = 512 * 1024;

const runtimeSource = 'src/index.ts';
const runtimeOutput = 'dist/main.js';
const pageSource = 'src/pages/ports.html';
const pageOutput = 'dist/pages/ports.html';

async function ensureFile(relativePath) {
  const file = path.join(ROOT, relativePath);
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error(`${relativePath} 不是文件`);
    return info;
  } catch (error) {
    if (error?.code === 'ENOENT') throw new Error(`缺少源码文件: ${relativePath}`);
    throw error;
  }
}

const manifest = JSON.parse(await readFile(path.join(ROOT, 'plugin.json'), 'utf8'));
if (manifest.runtime?.entry !== 'dist/main.js') {
  throw new Error('plugin.json 的 runtime.entry 必须是 dist/main.js');
}
const page = manifest.contributes?.uiEntries?.find((entry) => entry.id === 'ports');
if (page?.page !== 'dist/pages/ports.html') {
  throw new Error('plugin.json 的 ports 页面必须是 dist/pages/ports.html');
}

await ensureFile(runtimeSource);
await ensureFile(pageSource);
await rm(OUTPUT_DIR, { recursive: true, force: true });

await build({
  entryPoints: [path.join(ROOT, runtimeSource)],
  outfile: path.join(ROOT, runtimeOutput),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node12',
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'warning'
});

await mkdir(path.join(ROOT, path.dirname(pageOutput)), { recursive: true });
await copyFile(path.join(ROOT, pageSource), path.join(ROOT, pageOutput));

for (const [relativePath, maxBytes] of [
  [runtimeOutput, MAX_RUNTIME_BYTES],
  [pageOutput, MAX_PAGE_BYTES]
]) {
  const info = await stat(path.join(ROOT, relativePath));
  if (info.size > maxBytes) throw new Error(`${relativePath} 超过 ${maxBytes} bytes`);
}

console.log(`构建 remote-ports -> ${runtimeOutput}, ${pageOutput}`);
