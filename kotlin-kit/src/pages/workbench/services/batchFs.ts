import type { HostBridge } from './host';
import { shellQuote } from '../domain/planner';

const MAX_SCRIPT_CHARS = 3400;
const MAX_BATCH_EST_BYTES = 62 * 1024;
const PER_FILE_READ_BYTES = 60 * 1024; // dd bs=61440 count=1
const FRAME_TAG = '__KKF__';

export interface IndexedFile {
  path: string;
  size: number;
}

export interface GradleSnapshot {
  workspaceRoot: string;
  rootTopNames: string[];
  paths: Set<string>;
  sizes: Map<string, number>;
  files: Map<string, string>;
}

const READ_TAIL = `; do [ -f "$f" ] || continue; printf '${FRAME_TAG}%s\\000' "$f"; dd if="$f" bs=61440 count=1 2>/dev/null; printf '\\000'; done`;

function baseName(path: string): string {
  const i = path.lastIndexOf('/');
  return i >= 0 ? path.slice(i + 1) : path;
}

export function isConfigTextPath(path: string): boolean {
  return [
    'settings.gradle', 'settings.gradle.kts', 'build.gradle', 'build.gradle.kts',
    'local.properties', 'gradle-wrapper.properties'
  ].includes(baseName(path));
}

export function buildIndexScript(workspaceRoot: string, maxDepth = 6): string {
  const root = shellQuote(workspaceRoot);
  return [
    `ROOT=${root}`,
    "echo '__KK_ROOT_TOP__'",
    'ls -A "$ROOT" 2>/dev/null',
    "echo '__KK_INDEX__'",
    `find "$ROOT" -maxdepth ${maxDepth} -mindepth 1 \\( -name '.*' -o -name build -o -name out -o -name node_modules -o -name dist -o -name generated -o -name buildSrc \\) -prune -o -type f \\( -name settings.gradle -o -name settings.gradle.kts -o -name build.gradle -o -name build.gradle.kts -o -name gradlew -o -name local.properties -o -name gradle-wrapper.properties -o -name gradle-wrapper.jar -o -name AndroidManifest.xml \\) -exec wc -c {} +`
  ].join('\n');
}

export function parseWcLines(text: string): IndexedFile[] {
  const items: IndexedFile[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = line.trimEnd().match(/^\s*(\d+)\s+(.+)$/);
    if (!match || match[2] === 'total') continue;
    items.push({ path: match[2], size: Number(match[1]) });
  }
  return items;
}

export function parseIndexOutput(output: string): { rootTopNames: string[]; items: IndexedFile[] } {
  const lines = output.split(/\r?\n/);
  const markerIndex = lines.findIndex((line) => line.trim() === '__KK_INDEX__');
  const topStart = lines.findIndex((line) => line.trim() === '__KK_ROOT_TOP__');
  const topEnd = markerIndex >= 0 ? markerIndex : lines.length;
  const rootTopNames = topStart >= 0
    ? lines.slice(topStart + 1, topEnd).map((line) => line.trim()).filter(Boolean)
    : [];
  const indexText = markerIndex >= 0 ? lines.slice(markerIndex + 1).join('\n') : output;
  return { rootTopNames, items: parseWcLines(indexText) };
}

export function buildReadScript(items: IndexedFile[]): string {
  return `for f in ${items.map((item) => shellQuote(item.path)).join(' ')}${READ_TAIL}`;
}

export function planReadBatches(items: IndexedFile[]): IndexedFile[][] {
  const batches: IndexedFile[][] = [];
  let current: IndexedFile[] = [];
  let estBytes = 0;

  const estimatedBytes = (item: IndexedFile) => Math.min(item.size, PER_FILE_READ_BYTES) + 32;

  for (const item of items) {
    const nextBytes = estBytes + estimatedBytes(item);
    const nextScriptLen = buildReadScript([...current, item]).length;
    if (current.length > 0 && (nextBytes > MAX_BATCH_EST_BYTES || nextScriptLen > MAX_SCRIPT_CHARS)) {
      batches.push(current);
      current = [item];
      estBytes = estimatedBytes(item);
    } else {
      current.push(item);
      estBytes = nextBytes;
    }
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

export function parseFramedFiles(output: string): Map<string, string> {
  const result = new Map<string, string>();
  const parts = output.split('\0');
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const header = parts[i];
    const tagIndex = header.lastIndexOf(FRAME_TAG);
    if (tagIndex < 0) continue;
    const filePath = header.slice(tagIndex + FRAME_TAG.length);
    if (filePath.startsWith('/')) result.set(filePath, parts[i + 1]);
  }
  return result;
}

async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const output = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      output[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return output;
}

export async function readIndexedFiles(
  bridge: HostBridge,
  items: IndexedFile[]
): Promise<Map<string, string>> {
  const batches = planReadBatches(items);
  const merged = new Map<string, string>();
  const results = await mapLimit(batches, 3, (batch) =>
    bridge.bash(buildReadScript(batch), { timeout: 60 })
  );
  for (const result of results) {
    for (const [filePath, content] of parseFramedFiles(result.output)) {
      merged.set(filePath, content);
    }
  }
  return merged;
}

export async function readTextPathsBatched(
  bridge: HostBridge,
  paths: string[]
): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const groups: string[][] = [];
  let current: string[] = [];
  let currentLength = 40;
  for (const filePath of paths) {
    const quotedLength = shellQuote(filePath).length + 1;
    if (current.length > 0 && currentLength + quotedLength > 2800) {
      groups.push(current);
      current = [];
      currentLength = 40;
    }
    current.push(filePath);
    currentLength += quotedLength;
  }
  if (current.length > 0) groups.push(current);

  const allowed = new Set(paths);
  const sizeGroups = await mapLimit(groups, 4, async (group) => {
    const result = await bridge.bash(`wc -c ${group.map(shellQuote).join(' ')} 2>/dev/null`, { timeout: 45 });
    return parseWcLines(result.output).filter((item) => allowed.has(item.path));
  });
  return readIndexedFiles(bridge, sizeGroups.flat());
}

const XML_BUDGET_BYTES = 60 * 1024;

export function buildXmlBatchScript(moduleDir: string, expectedDirs: string[]): string {
  const dirs = (expectedDirs.length > 0 ? expectedDirs.slice(0, 8) : ['test'])
    .map((dir) => shellQuote(`${moduleDir}/build/test-results/${dir}`))
    .join(' ');
  return [
    'B=0; M=0;',
    `for d in ${dirs}; do`,
    '  [ -d "$d" ] || continue',
    '  for f in "$d"/*.xml; do',
    '    [ -f "$f" ] || continue',
    '    S=$(wc -c < "$f" 2>/dev/null || echo 999999)',
    `    if [ "$S" -gt ${XML_BUDGET_BYTES} ]; then M=1; continue; fi`,
    '    N=$((B + S))',
    `    if [ "$N" -gt ${XML_BUDGET_BYTES} ]; then M=1; continue; fi`,
    '    B=$N',
    `    printf '${FRAME_TAG}%s\\000' "$f"`,
    '    cat "$f" 2>/dev/null',
    "    printf '\\000'",
    '  done',
    'done',
    "printf '__KKSKIP__%s\\000\\000' \"$M\""
  ].join('\n');
}

export function parseXmlBatchOutput(output: string): {
  files: Array<{ path: string; content: string }>;
  skipped: boolean;
} {
  const filesMap = parseFramedFiles(output);
  const files = Array.from(filesMap.entries()).map(([path, content]) => ({ path, content }));
  const skipMatch = output.match(/__KKSKIP__(\d+)\u0000/);
  return { files, skipped: Boolean(skipMatch && Number(skipMatch[1]) > 0) };
}

export async function fetchGradleSnapshot(
  bridge: HostBridge,
  workspaceRoot: string
): Promise<GradleSnapshot> {
  let indexResult = await bridge.bash(buildIndexScript(workspaceRoot, 6), { timeout: 60 });
  if (indexResult.truncated) {
    indexResult = await bridge.bash(buildIndexScript(workspaceRoot, 4), { timeout: 60 });
  }
  const parsed = parseIndexOutput(indexResult.output);
  const files = await readIndexedFiles(
    bridge,
    parsed.items.filter((item) => isConfigTextPath(item.path))
  );
  return {
    workspaceRoot,
    rootTopNames: parsed.rootTopNames,
    paths: new Set(parsed.items.map((item) => item.path)),
    sizes: new Map(parsed.items.map((item) => [item.path, item.size])),
    files
  };
}
