#!/usr/bin/env node

import { access, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const ROOT_REPOSITORY = JSON.parse(
  await readFile(path.join(ROOT, 'package.json'), 'utf8')
).repository;
const OUTPUT_DIR = path.join(ROOT, '.artifacts');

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
    const manifestFile = path.join(dir, 'plugin.json');
    if (!await exists(manifestFile)) continue;
    const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
    if (manifest.repository !== ROOT_REPOSITORY) continue;
    plugins.push({ name: entry.name, dir, manifest });
  }
  return plugins.sort((a, b) => a.name.localeCompare(b.name));
}

function isRelativePath(value) {
  if (typeof value !== 'string' || !value || value.startsWith('/') || value.includes('://')) return false;
  const normalized = value.replaceAll('\\', '/');
  return !normalized.split('/').some((part) => part === '' || part === '.' || part === '..');
}

function collectStrings(value, output) {
  if (typeof value === 'string') {
    output.add(value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectStrings(item, output));
    return;
  }
  if (value && typeof value === 'object') {
    Object.values(value).forEach((item) => collectStrings(item, output));
  }
}

async function collectPackagePaths(plugin) {
  const paths = new Set(['plugin.json']);
  const strings = new Set();
  collectStrings(plugin.manifest, strings);

  for (const value of strings) {
    if (!isRelativePath(value)) continue;
    const candidate = path.join(plugin.dir, value);
    if (!await exists(candidate)) continue;
    const info = await stat(candidate);
    if (info.isDirectory()) {
      paths.add(value);
    } else {
      paths.add(value);
      if (/\.html?$/i.test(value)) paths.add(path.posix.dirname(value.replaceAll('\\', '/')));
    }
  }

  if (plugin.manifest.runtime?.dependencies) {
    for (const file of ['package.json', 'package-lock.json', 'requirements.txt']) {
      if (await exists(path.join(plugin.dir, file))) paths.add(file);
    }
  }
  return [...paths].sort();
}

function runZip(plugin, paths, target) {
  const script = `
import pathlib
import sys
import zipfile

target = pathlib.Path(sys.argv[1])
root = pathlib.Path(sys.argv[2])
paths = sys.argv[3:]
written = set()
with zipfile.ZipFile(target, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
    for raw in paths:
        path = root / raw
        candidates = path.rglob('*') if path.is_dir() else [path]
        for candidate in sorted(candidates):
            if candidate.is_dir():
                continue
            if candidate.is_symlink():
                raise SystemExit(f'symbolic link is not supported: {candidate}')
            relative = candidate.relative_to(root).as_posix()
            if relative in written:
                continue
            archive.write(candidate, relative)
            written.add(relative)
`;
  return new Promise((resolve, reject) => {
    const child = spawn('python3', ['-c', script, target, plugin.dir, ...paths], {
      cwd: ROOT,
      stdio: 'inherit'
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${plugin.name}: zip 失败（${signal || code}）`));
    });
  });
}

const requested = new Set(process.argv.slice(2));
const plugins = await discoverPlugins();
const selected = requested.size === 0
  ? plugins
  : plugins.filter((plugin) => requested.has(plugin.name) || requested.has(plugin.manifest.id));

if (selected.length === 0) {
  throw new Error(requested.size === 0 ? '没有找到可打包的插件' : `没有找到插件: ${[...requested].join(', ')}`);
}

await mkdir(OUTPUT_DIR, { recursive: true });
for (const plugin of selected) {
  const version = plugin.manifest.version;
  if (typeof version !== 'string' || !version) throw new Error(`${plugin.name}: plugin.json 缺少 version`);
  const target = path.join(OUTPUT_DIR, `${plugin.manifest.id}_${version}.zip`);
  await rm(target, { force: true });
  const paths = await collectPackagePaths(plugin);
  await runZip(plugin, paths, target);
  console.log(`打包 ${plugin.name} -> ${path.relative(ROOT, target)} (${paths.join(', ')})`);
}
