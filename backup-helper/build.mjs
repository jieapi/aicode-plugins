#!/usr/bin/env node

import { build } from 'esbuild';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_SOURCE = 'src/index.ts';
const MAX_RUNTIME_BYTES = 512 * 1024;

const manifest = JSON.parse(await readFile(path.join(ROOT, 'plugin.json'), 'utf8'));
const entry = manifest.runtime?.entry;
if (typeof entry !== 'string' || !entry || path.isAbsolute(entry) || entry.split('/').includes('..')) {
  throw new Error('plugin.json 的 runtime.entry 必须是插件目录内的相对路径');
}

await rm(path.dirname(path.join(ROOT, entry)), { recursive: true, force: true });
await mkdir(path.dirname(path.join(ROOT, entry)), { recursive: true });

await build({
  entryPoints: [path.join(ROOT, RUNTIME_SOURCE)],
  outfile: path.join(ROOT, entry),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node12',
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'warning'
});

const info = await stat(path.join(ROOT, entry));
if (info.size > MAX_RUNTIME_BYTES) {
  throw new Error(`${entry} 超过 ${MAX_RUNTIME_BYTES} bytes`);
}

console.log(`构建 backup-helper -> ${entry} (${info.size} bytes)`);
