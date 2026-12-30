import type { AddBuildTypeResult, BuildTypeInfo, BuildTypeSpec, FlavorInfo } from './types';
import {
  createGradleSourceView,
  findAndroidBlock,
  findMatchingPair,
  findNamedBlockRange,
  isKotlinKeyword,
  skipStatement,
  type BlockRange,
  type GradleSourceView
} from './gradleLexer';

export { createGradleSourceView, findMatchingPair };

const NON_TYPE_BLOCKS = new Set([
  'all', 'configureEach', 'matching', 'configure', 'withType', 'each', 'if', 'for', 'while', 'when',
  'try', 'else', 'do', 'apply', 'afterEvaluate', 'beforeResolve', 'buildTypes', 'android', 'defaultConfig'
]);

export interface BlockEntry {
  name: string;
  bodyStart: number;
  bodyEnd: number;
  closeBrace: number;
}

export function scanTopLevelEntries(view: GradleSourceView, bodyStart: number, bodyEnd: number): BlockEntry[] {
  const entries: BlockEntry[] = [];
  let i = bodyStart;

  while (i < bodyEnd) {
    const ch = view.mask[i];
    if (!ch || /\s/.test(ch) || ch === ';') {
      i += 1;
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < bodyEnd && /[A-Za-z0-9_]/.test(view.mask[j])) j += 1;
      const identifier = view.clean.slice(i, j);
      while (j < bodyEnd && /[ \t\r]/.test(view.mask[j])) j += 1;

      if (view.mask[j] === '(') {
        const closeParen = findMatchingPair(view.mask, j, '(', ')');
        if (closeParen > 0 && closeParen < bodyEnd) {
          let k = closeParen + 1;
          while (k < bodyEnd && /\s/.test(view.mask[k])) k += 1;
          if (view.mask[k] === '{') {
            const closeBrace = findMatchingPair(view.mask, k);
            if (closeBrace < 0 || closeBrace > bodyEnd) break;
            const argText = view.clean.slice(j, closeParen + 1);
            const nameMatch = argText.match(/["']([A-Za-z_][A-Za-z0-9_]*)["']/);
            const isFactory = ['create', 'register', 'maybeCreate', 'getByName', 'named'].includes(identifier);
            if (isFactory && nameMatch && !NON_TYPE_BLOCKS.has(nameMatch[1])) {
              entries.push({ name: nameMatch[1], bodyStart: k + 1, bodyEnd: closeBrace, closeBrace });
            }
            i = closeBrace + 1;
            continue;
          }
        }
        i = skipStatement(view.mask, i, bodyEnd);
        continue;
      }

      if (view.mask[j] === '{') {
        const closeBrace = findMatchingPair(view.mask, j);
        if (closeBrace < 0 || closeBrace > bodyEnd) break;
        if (!NON_TYPE_BLOCKS.has(identifier)) {
          entries.push({ name: identifier, bodyStart: j + 1, bodyEnd: closeBrace, closeBrace });
        }
        i = closeBrace + 1;
        continue;
      }
      i = skipStatement(view.mask, i, bodyEnd);
      continue;
    }

    if (ch === '{') {
      const closeBrace = findMatchingPair(view.mask, i);
      i = closeBrace > i && closeBrace < bodyEnd ? closeBrace + 1 : i + 1;
      continue;
    }
    i += 1;
  }
  return entries;
}

function findDomainBlock(view: GradleSourceView, name: string): BlockRange | null {
  const android = findAndroidBlock(view);
  if (android) {
    const nested = findNamedBlockRange(view, name, android.bodyStart, android.bodyEnd);
    if (nested) return nested;
  }
  return findNamedBlockRange(view, name);
}

function extractQuoted(text: string, property: string): string | undefined {
  const match = text.match(new RegExp(`\\b${property}\\s*(?:=)?\\s*["']([^"']*)["']`));
  return match ? match[1].replace(/\\(["'\\])/g, '$1') : undefined;
}

function extractBoolean(text: string, property: string): boolean | undefined {
  const match = text.match(new RegExp(`\\b${property}\\s*(?:=)?\\s*(true|false)\\b`));
  return match ? match[1] === 'true' : undefined;
}

function buildTypeInfo(name: string, body: string, implicit = false): BuildTypeInfo {
  const initWith = body.match(
    /initWith\s*\(\s*(?:getByName|named)\s*\(\s*["']([^"']+)["']\s*\)\s*\)|initWith\s+buildTypes\.(?:getByName\(\s*["']([^"']+)["']\s*\)|([A-Za-z_][A-Za-z0-9_]*))|initWith\s*\(\s*buildTypes\s*\[\s*["']([^"']+)["']\s*\]\s*\)/
  );
  const minify = extractBoolean(body, 'isMinifyEnabled') ?? extractBoolean(body, 'minifyEnabled');
  const debuggable = extractBoolean(body, 'isDebuggable') ?? extractBoolean(body, 'debuggable');
  return {
    name,
    baseType: initWith ? initWith[1] || initWith[2] || initWith[3] || initWith[4] : undefined,
    applicationIdSuffix: extractQuoted(body, 'applicationIdSuffix'),
    versionNameSuffix: extractQuoted(body, 'versionNameSuffix'),
    minifyEnabled: minify,
    debuggable,
    implicit: implicit || undefined
  };
}

export function parseExplicitBuildTypes(source: string): BuildTypeInfo[] {
  const view = createGradleSourceView(source);
  const range = findDomainBlock(view, 'buildTypes');
  if (!range) return [];
  return scanTopLevelEntries(view, range.bodyStart, range.bodyEnd).map((entry) =>
    buildTypeInfo(entry.name, view.clean.slice(entry.bodyStart, entry.bodyEnd))
  );
}

export function normalizeAndroidBuildTypes(explicit: BuildTypeInfo[]): BuildTypeInfo[] {
  const result: BuildTypeInfo[] = [];
  const push = (item: BuildTypeInfo) => {
    if (!result.some((existing) => existing.name === item.name)) result.push(item);
  };
  push(explicit.find((item) => item.name === 'debug') || { name: 'debug', debuggable: true, implicit: true });
  push(explicit.find((item) => item.name === 'release') || { name: 'release', minifyEnabled: false, implicit: true });
  explicit.forEach(push);
  return result;
}

export function parseFlavorConfig(source: string): { flavors: FlavorInfo[]; dimensions: string[] } {
  const view = createGradleSourceView(source);
  const dimensions: string[] = [];
  const dimRegex = /flavorDimensions\s*(?:\+=|=)?\s*(?:listOf\s*\(|setOf\s*\()?\s*((?:["'][A-Za-z0-9_-]+["']\s*(?:,\s*)?)+)\s*\)?/g;
  let match: RegExpExecArray | null;
  while ((match = dimRegex.exec(view.clean)) !== null) {
    for (const token of match[1].match(/["']([^"']+)["']/g) || []) {
      const value = token.slice(1, -1);
      if (value && !dimensions.includes(value)) dimensions.push(value);
    }
  }

  const range = findDomainBlock(view, 'productFlavors');
  if (!range) return { flavors: [], dimensions };
  const flavors: FlavorInfo[] = [];
  for (const entry of scanTopLevelEntries(view, range.bodyStart, range.bodyEnd)) {
    const body = view.clean.slice(entry.bodyStart, entry.bodyEnd);
    const dimension = extractQuoted(body, 'dimension') || dimensions[0] || 'default';
    if (!dimensions.includes(dimension)) dimensions.push(dimension);
    flavors.push({ name: entry.name, dimension, applicationIdSuffix: extractQuoted(body, 'applicationIdSuffix') });
  }
  return { flavors, dimensions };
}

export function parseProjectNameFromSettings(settings: string): string | undefined {
  return createGradleSourceView(settings).clean.match(/\brootProject\s*\.\s*name\s*=\s*["']([^"']+)["']/)?.[1];
}

export function normalizeGradleModulePath(raw: string): string {
  const trimmed = raw.trim().replace(/^:/, '').replace(/:$/, '');
  return trimmed ? `:${trimmed.split(':').filter(Boolean).join(':')}` : ':';
}

export function parseSettingsModules(settings: string): {
  modules: Array<{ path: string; relativeDir: string }>;
  projectDirs: Record<string, string>;
} {
  const clean = createGradleSourceView(settings).clean;
  const modulePaths: string[] = [];
  const includeRegex = /\binclude\s*\(([^)]*)\)|\binclude\s+([^\n;]+)/g;
  let match: RegExpExecArray | null;
  while ((match = includeRegex.exec(clean)) !== null) {
    for (const token of (match[1] ?? match[2] ?? '').match(/["']([^"']+)["']/g) || []) {
      const value = token.slice(1, -1);
      const normalized = normalizeGradleModulePath(value);
      if (normalized !== ':' && !modulePaths.includes(normalized)) modulePaths.push(normalized);
    }
  }

  const projectDirs: Record<string, string> = {};
  const dirRegex = /\bproject\s*\(\s*["']([^"']+)["']\s*\)\s*\.\s*projectDir\s*=\s*file\s*\(\s*["']([^"']+)["']\s*\)/g;
  while ((match = dirRegex.exec(clean)) !== null) {
    projectDirs[normalizeGradleModulePath(match[1])] = match[2].replace(/\\/g, '/');
  }

  return {
    modules: modulePaths.map((path) => ({
      path,
      relativeDir: (projectDirs[path] || path.slice(1).replace(/:/g, '/')).replace(/^\.\//, '').replace(/\/+$/, '')
    })),
    projectDirs
  };
}

export function isAggregatorPluginsFile(source: string): boolean {
  const view = createGradleSourceView(source);
  const range = findNamedBlockRange(view, 'plugins');
  if (!range) return false;
  const body = view.clean.slice(range.bodyStart, range.bodyEnd);
  const regex = /(?:\bid\s*\(\s*["'][^"']+["']\s*\)|\bid\s+["'][^"']+["']|\bkotlin\s*\(\s*["'][^"']+["']\s*\)|\balias\s*\([^)]*\))/g;
  const matches = Array.from(body.matchAll(regex));
  for (let i = 0; i < matches.length; i += 1) {
    const start = matches[i].index || 0;
    const end = i + 1 < matches.length ? matches[i + 1].index || body.length : body.length;
    if (!body.slice(start, end).includes('apply false')) return false;
  }
  if (matches.length === 0 && /^\s*(?:java|java-library|application)\b/m.test(body)) return false;
  return !/\bandroid\s*\{/.test(view.mask);
}

function isValidSuffix(value: string): boolean {
  return value === '' || /^[._-][A-Za-z0-9._-]{0,31}$/.test(value);
}

function formatSnippet(spec: BuildTypeSpec, kts: boolean): string {
  const q = kts
    ? (value: string) => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
    : (value: string) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  const lines = [
    `create(${q(spec.name)}) {`,
    kts ? `    initWith(getByName(${q(spec.baseType)}))` : `    initWith buildTypes.getByName(${q(spec.baseType)})`
  ];
  if (spec.applicationIdSuffix) {
    lines.push(kts ? `    applicationIdSuffix = ${q(spec.applicationIdSuffix)}` : `    applicationIdSuffix ${q(spec.applicationIdSuffix)}`);
  }
  if (spec.versionNameSuffix) {
    lines.push(kts ? `    versionNameSuffix = ${q(spec.versionNameSuffix)}` : `    versionNameSuffix ${q(spec.versionNameSuffix)}`);
  }
  lines.push(
    kts ? `    isMinifyEnabled = ${spec.minify}` : `    minifyEnabled ${spec.minify}`,
    kts ? `    isDebuggable = ${spec.debuggable}` : `    debuggable ${spec.debuggable}`
  );
  for (const fallback of spec.matchingFallbacks) lines.push(`    matchingFallbacks += ${q(fallback)}`);
  lines.push('}');
  return lines.join('\n');
}

function insertInsideBlock(source: string, range: BlockRange, blockText: string): string {
  const closeBrace = range.closeBrace;
  const lastNewline = source.lastIndexOf('\n', closeBrace - 1);
  const lineStart = lastNewline >= 0 ? lastNewline + 1 : closeBrace;
  const whitespace = source.slice(lineStart, closeBrace);
  const onOwnLine = /^\s*$/.test(whitespace);
  const closingIndent = onOwnLine ? whitespace : '';
  const insertAt = onOwnLine ? lineStart : closeBrace;
  const childIndent = `${closingIndent}    `;
  const indented = blockText.split('\n').map((line) => `${childIndent}${line}`).join('\n');
  const previousChar = source.slice(0, insertAt).trimEnd().slice(-1);
  const separator = previousChar === '{' ? (insertAt === closeBrace ? '\n' : '') : '\n';
  return `${source.slice(0, insertAt)}${separator}${indented}\n${source.slice(insertAt)}`;
}

export function addAndroidBuildType(source: string, spec: BuildTypeSpec, kts: boolean): AddBuildTypeResult {
  const normalized: BuildTypeSpec = {
    ...spec,
    name: spec.name.trim(),
    applicationIdSuffix: spec.applicationIdSuffix.trim(),
    versionNameSuffix: spec.versionNameSuffix.trim(),
    matchingFallbacks: spec.matchingFallbacks.map((item) => item.trim()).filter(Boolean)
  };
  const snippet = formatSnippet({ ...normalized, name: normalized.name || 'beta' }, kts);
  const fail = (error: string): AddBuildTypeResult => ({ ok: false, content: source, snippet, error });

  if (!/^[A-Za-z][A-Za-z0-9_]{0,48}$/.test(normalized.name) || isKotlinKeyword(normalized.name)) {
    return fail('名称需以字母开头，仅含字母、数字和下划线，且不能是 Kotlin 关键字');
  }
  if (!isValidSuffix(normalized.applicationIdSuffix) || !isValidSuffix(normalized.versionNameSuffix)) {
    return fail('包名/版本名后缀需以 .、_ 或 - 开头，也可以留空');
  }

  const existing = normalizeAndroidBuildTypes(parseExplicitBuildTypes(source));
  if (existing.some((item) => item.name === normalized.name)) return fail(`构建类型 ${normalized.name} 已存在`);
  if (!existing.some((item) => item.name === normalized.baseType)) {
    return fail(`继承的构建类型不存在：${normalized.baseType}`);
  }
  const badFallback = normalized.matchingFallbacks.find((item) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(item));
  if (badFallback) return fail(`matchingFallbacks 含无效名称：${badFallback}`);

  const view = createGradleSourceView(source);
  const range = findDomainBlock(view, 'buildTypes');
  if (range) return { ok: true, content: insertInsideBlock(source, range, snippet), snippet, error: '' };

  const android = findAndroidBlock(view);
  if (!android) return fail('未找到 android { ... } 配置块，可复制代码片段手动加入');

  const wrapped = `buildTypes {\n${snippet.split('\n').map((line) => `    ${line}`).join('\n')}\n}`;
  return { ok: true, content: insertInsideBlock(source, android, wrapped), snippet: wrapped, error: '' };
}
