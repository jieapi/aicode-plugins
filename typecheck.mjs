#!/usr/bin/env node

import { access, readFile, readdir } from 'node:fs/promises';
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

async function runNpm(plugin) {
  return new Promise((resolve, reject) => {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const child = spawn(npm, ['--prefix', plugin.dir, 'run', 'typecheck'], {
      cwd: ROOT,
      stdio: 'inherit'
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${plugin.name}: npm run typecheck 失败（${signal || code}）`));
    });
  });
}

const entries = await readdir(ROOT, { withFileTypes: true });
const plugins = [];
for (const entry of entries) {
  if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
  const dir = path.join(ROOT, entry.name);
  const manifestFile = path.join(dir, 'plugin.json');
  const packageFile = path.join(dir, 'package.json');
  if (!await exists(manifestFile) || !await exists(packageFile)) continue;
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
  if (manifest.repository !== ROOT_REPOSITORY) continue;
  const packageJson = JSON.parse(await readFile(packageFile, 'utf8'));
  if (packageJson.scripts?.typecheck) plugins.push({ name: entry.name, dir });
}

for (const plugin of plugins.sort((a, b) => a.name.localeCompare(b.name))) {
  console.log(`类型检查 ${plugin.name}`);
  await runNpm(plugin);
}

if (plugins.length === 0) console.log('没有找到带 typecheck 脚本的插件');
