#!/usr/bin/env node

import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const ROOT_REPOSITORY = JSON.parse(
  await readFile(path.join(ROOT, 'package.json'), 'utf8')
).repository;

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function discoverPlugins() {
  const entries = await readdir(ROOT, { withFileTypes: true });
  const plugins = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const dir = path.join(ROOT, entry.name);
    if (!(await exists(path.join(dir, 'plugin.json')))) continue;
    const manifest = JSON.parse(await readFile(path.join(dir, 'plugin.json'), 'utf8'));
    if (manifest.repository !== ROOT_REPOSITORY) continue;
    plugins.push({ name: entry.name, dir, manifest });
  }
  return plugins.sort((a, b) => a.name.localeCompare(b.name));
}

function runNpm(plugin, script) {
  return new Promise((resolve, reject) => {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const child = spawn(npm, ['--prefix', plugin.dir, 'run', script], {
      cwd: ROOT,
      stdio: 'inherit'
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${plugin.name}: npm run ${script} 失败（${signal || code}）`));
    });
  });
}

const requested = new Set(process.argv.slice(2));
const plugins = await discoverPlugins();
const selected = requested.size === 0
  ? plugins
  : plugins.filter((plugin) => requested.has(plugin.name) || requested.has(plugin.manifest.id));

if (selected.length === 0) {
  throw new Error(requested.size === 0 ? '没有找到可构建的插件' : `没有找到插件: ${[...requested].join(', ')}`);
}

for (const plugin of selected) {
  const packageFile = path.join(plugin.dir, 'package.json');
  if (!await exists(packageFile)) {
    console.log(`跳过 ${plugin.name}：没有 package.json，保留现有构建产物`);
    continue;
  }
  const packageJson = JSON.parse(await readFile(packageFile, 'utf8'));
  if (!packageJson.scripts?.build) {
    console.log(`跳过 ${plugin.name}：没有 build 脚本，保留现有构建产物`);
    continue;
  }
  console.log(`构建 ${plugin.name} (${plugin.manifest.id}@${plugin.manifest.version})`);
  await runNpm(plugin, 'build');
}
