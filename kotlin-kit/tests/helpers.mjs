import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const testsDir = path.dirname(fileURLToPath(import.meta.url));
export const projectRoot = path.resolve(testsDir, '..');
const cacheDir = path.join(projectRoot, 'node_modules', '.cache', 'kotlin-kit-tests');
fs.mkdirSync(cacheDir, { recursive: true });

const rawPlugin = {
  name: 'kotlin-kit-test-raw',
  setup(builder) {
    builder.onResolve({ filter: /\?raw$/ }, (args) => ({
      path: path.resolve(args.resolveDir, args.path.slice(0, -4)),
      namespace: 'kotlin-kit-raw'
    }));
    builder.onLoad({ filter: /.*/, namespace: 'kotlin-kit-raw' }, (args) => ({
      contents: fs.readFileSync(args.path, 'utf8'),
      loader: 'text'
    }));
  }
};

const cache = new Map();

export async function loadTsModule(relativePath) {
  const entry = path.resolve(projectRoot, relativePath);
  const cached = cache.get(entry);
  if (cached) return cached;

  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    external: ['vue'],
    plugins: [rawPlugin],
    logLevel: 'silent'
  });
  const cacheFile = path.join(cacheDir, `${relativePath.replace(/[^A-Za-z0-9_.-]/g, '_')}.mjs`);
  fs.writeFileSync(cacheFile, result.outputFiles[0].text, 'utf8');
  const promise = import(pathToFileURL(cacheFile).href);
  cache.set(entry, promise);
  return promise;
}
