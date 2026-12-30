import type {
  BuildTypeInfo,
  FlavorInfo,
  GradleModule,
  ModuleConfig,
  ProjectKind,
  VariantOption
} from './types';
import {
  createGradleSourceView,
  findMatchingPair,
  normalizeAndroidBuildTypes,
  parseExplicitBuildTypes,
  parseFlavorConfig
} from './gradleDsl';

function extractQuotedProperty(source: string, names: string[]): string | undefined {
  const view = createGradleSourceView(source);
  for (const name of names) {
    const match = view.clean.match(new RegExp(`\\b${name}\\s*(?:=)?\\s*["']([^"']+)["']`));
    if (match) return match[1];
  }
  return undefined;
}

function extractNumericOrCall(source: string, names: string[]): string | undefined {
  const view = createGradleSourceView(source);
  for (const name of names) {
    const stringMatch = view.clean.match(new RegExp(`\\b${name}\\s*(?:=)?\\s*["']([^"']+)["']`));
    if (stringMatch) return stringMatch[1];
    const rawMatch = view.clean.match(new RegExp(`\\b${name}\\s*(?:=)?\\s*([A-Za-z_]\\w*\\(\\)|\\d+)`));
    if (rawMatch) return rawMatch[1];
  }
  return undefined;
}

function extractPluginsBlockContent(source: string): string {
  const view = createGradleSourceView(source);
  const regex = /\bplugins\s*\{/g;
  const match = regex.exec(view.mask);
  if (!match) return '';
  const openBrace = view.mask.indexOf('{', match.index);
  const closeBrace = findMatchingPair(view.mask, openBrace);
  if (closeBrace < 0) return '';
  return view.clean.slice(openBrace + 1, closeBrace);
}

export function parsePluginIds(source: string): string[] {
  const pluginsText = extractPluginsBlockContent(source);
  const ids: string[] = [];
  const add = (value: string) => {
    if (value && !ids.includes(value)) ids.push(value);
  };

  const idParen = /\bid\s*\(\s*["']([^"']+)["']\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = idParen.exec(pluginsText)) !== null) add(match[1]);

  const idBare = /\bid\s+["']([^"']+)["']/g;
  while ((match = idBare.exec(pluginsText)) !== null) add(match[1]);

  const kotlinCall = /\bkotlin\s*\(\s*["']([^"']+)["']\s*\)/g;
  while ((match = kotlinCall.exec(pluginsText)) !== null) {
    add(`org.jetbrains.kotlin.${match[1]}`);
  }

  const kotlinBare = /\bkotlin\s+["']([^"']+)["']/g;
  while ((match = kotlinBare.exec(pluginsText)) !== null) {
    add(`org.jetbrains.kotlin.${match[1]}`);
  }

  const aliasRegex = /\balias\s*\(\s*libs\.plugins\.([A-Za-z0-9_.]+)/g;
  while ((match = aliasRegex.exec(pluginsText)) !== null) {
    add(`alias:${match[1]}`);
  }

  const applyRegex = /\bapply\s+plugin\s*:\s*["']([^"']+)["']/g;
  const view = createGradleSourceView(source);
  while ((match = applyRegex.exec(view.clean)) !== null) {
    const name = match[1];
    if (name === 'kotlin' || name === 'kotlin-android') add('org.jetbrains.kotlin.android');
    else if (name === 'kotlin-jvm') add('org.jetbrains.kotlin.jvm');
    else add(name);
  }

  const lines = pluginsText
    .split(/[\n;]/)
    .map((line) => line.trim())
    .filter((line) => /^(java|java-library|application)$/.test(line));
  for (const line of lines) add(line);

  return ids;
}

export function detectProjectKind(
  moduleSource: string,
  rootSource: string,
  hasManifest: boolean
): { kind: ProjectKind; plugins: string[] } {
  const plugins = parsePluginIds(moduleSource);
  const combinedPlugins = plugins.length > 0 ? plugins : parsePluginIds(rootSource);
  const view = createGradleSourceView(moduleSource);
  const hasAndroidBlock = /\bandroid\s*\{/.test(view.mask);
  const text = `${moduleSource}\n${plugins.join('\n')}`;
  const rootText = `${rootSource}\n${parsePluginIds(rootSource).join('\n')}`;

  const isLib =
    plugins.includes('com.android.library') ||
    plugins.includes('alias:android.library') ||
    /id\s*\(\s*["']com\.android\.library["']\s*\)/.test(text);
  const isApp =
    plugins.includes('com.android.application') ||
    plugins.includes('alias:android.application') ||
    /id\s*\(\s*["']com\.android\.application["']\s*\)/.test(text) ||
    plugins.includes('alias:kotlin.android');

  if (isLib) return { kind: 'android-lib', plugins: combinedPlugins };
  if (isApp || hasAndroidBlock || hasManifest || rootText.includes('alias:android.application')) {
    if (isLib) return { kind: 'android-lib', plugins: combinedPlugins };
    return { kind: hasManifest || hasAndroidBlock || isApp ? 'android-app' : 'unknown', plugins: combinedPlugins };
  }

  const isKotlinJvm =
    plugins.includes('org.jetbrains.kotlin.jvm') ||
    plugins.includes('alias:kotlin.jvm') ||
    plugins.includes('org.jetbrains.kotlin.multiplatform') ||
    /kotlin\s*\(\s*["']jvm["']\s*\)/.test(moduleSource);
  if (isKotlinJvm) return { kind: 'kotlin-jvm', plugins: combinedPlugins };

  if (plugins.includes('java') || plugins.includes('java-library') || plugins.includes('application')) {
    return { kind: 'java-jvm', plugins: combinedPlugins };
  }

  if (rootText.includes('org.jetbrains.kotlin.jvm') || rootText.includes('alias:kotlin.jvm')) {
    return { kind: 'kotlin-jvm', plugins: combinedPlugins };
  }
  return { kind: 'unknown', plugins: combinedPlugins };
}

export function parseModuleConfig(
  source: string,
  rootSource: string,
  kind: ProjectKind,
  isKotlinDsl: boolean
): ModuleConfig {
  const versionSource = `${source}\n${rootSource}`;
  const agpMatch = versionSource.match(
    /(?:id\s*\(\s*["']com\.android\.application["']\s*\)|id\s+["']com\.android\.application["'])\s+version\s+["']([^"']+)["']/
  );
  const agpClasspath = versionSource.match(/com\.android\.tools\.build:gradle:([0-9][^"'\s)]*)/);
  const kotlinMatch = versionSource.match(
    /(?:kotlin\s*\(\s*["'](?:android|jvm)["']\s*\)|org\.jetbrains\.kotlin\.(?:android|jvm))\s+version\s+["']([^"']+)["']/
  );

  const jvmEnum = versionSource.match(/JVM_(\d+)/);
  const jvmText = source.match(/\bjvmTarget\s*(?:=|\.set\s*\()?\s*["']?([0-9]+(?:\.[0-9]+)?)["']?\s*\)?/);

  const config: ModuleConfig = {
    applicationId: extractQuotedProperty(source, ['applicationId']),
    namespace: extractQuotedProperty(source, ['namespace']),
    compileSdk: extractNumericOrCall(source, ['compileSdk', 'compileSdkVersion']),
    minSdk: extractNumericOrCall(source, ['minSdk', 'minSdkVersion']),
    targetSdk: extractNumericOrCall(source, ['targetSdk', 'targetSdkVersion']),
    versionName: extractQuotedProperty(source, ['versionName']),
    versionCode: extractNumericOrCall(source, ['versionCode']),
    kotlinVersion: kotlinMatch ? kotlinMatch[1] : undefined,
    agpVersion: agpMatch ? agpMatch[1] : agpClasspath ? agpClasspath[1] : undefined,
    jvmTarget: jvmEnum ? jvmEnum[1] : jvmText ? jvmText[1] : undefined,
    mainClass: extractQuotedProperty(source, ['mainClass', 'mainClassName'])
  };

  if (!isKotlinDsl && kind.startsWith('android')) {
    config.mainClass = undefined;
  }
  return config;
}

export interface BuildModuleInput {
  path: string;
  dir: string;
  buildFile: string;
  buildSource: string;
  rootBuildSource: string;
  hasManifest: boolean;
}

export function buildModuleInfo(input: BuildModuleInput): GradleModule {
  const isKotlinDsl = input.buildFile.endsWith('.kts');
  const { kind, plugins } = detectProjectKind(input.buildSource, input.rootBuildSource, input.hasManifest);
  const isAndroid = kind === 'android-app' || kind === 'android-lib';
  const explicitBuildTypes = isAndroid
    ? normalizeAndroidBuildTypes(parseExplicitBuildTypes(input.buildSource))
    : parseExplicitBuildTypes(input.buildSource);
  const { flavors, dimensions } = isAndroid
    ? parseFlavorConfig(input.buildSource)
    : { flavors: [] as FlavorInfo[], dimensions: [] as string[] };

  return {
    path: input.path,
    dir: input.dir,
    name: input.path === ':' ? input.dir.split('/').filter(Boolean).pop() || 'root' : input.path.slice(1).replace(/:/g, '/'),
    buildFile: input.buildFile,
    kind,
    isKotlinDsl,
    plugins,
    buildTypes: explicitBuildTypes,
    flavors,
    flavorDimensions: dimensions,
    config: parseModuleConfig(input.buildSource, input.rootBuildSource, kind, isKotlinDsl)
  };
}

export function flavorDimensionsOrder(flavors: FlavorInfo[], dimensions: string[]): string[] {
  const ordered = [...dimensions];
  for (const flavor of flavors) {
    if (!ordered.includes(flavor.dimension)) ordered.push(flavor.dimension);
  }
  return ordered.filter((dimension) => flavors.some((flavor) => flavor.dimension === dimension));
}

export function flavorsInDimension(flavors: FlavorInfo[], dimension: string): FlavorInfo[] {
  return flavors.filter((flavor) => flavor.dimension === dimension);
}

export function computeFlavorCombinations(
  flavors: FlavorInfo[],
  dimensions: string[],
  maxCombinations = 96
): string[][] {
  const orderedDims = flavorDimensionsOrder(flavors, dimensions);
  if (orderedDims.length === 0) return [[]];
  let combos: string[][] = [[]];
  for (const dimension of orderedDims) {
    const names = flavorsInDimension(flavors, dimension).map((flavor) => flavor.name);
    if (names.length === 0) continue;
    const next: string[][] = [];
    for (const prefix of combos) {
      for (const name of names) {
        next.push([...prefix, name]);
        if (next.length >= maxCombinations) break;
      }
      if (next.length >= maxCombinations) break;
    }
    combos = next.length > 0 ? next : combos;
  }
  return combos;
}

export function lowerFirst(value: string): string {
  return value ? value.charAt(0).toLowerCase() + value.slice(1) : value;
}

export function capitalize(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

export function resolveVariantName(buildType: string, flavorNames: string[]): string {
  const cleanBuildType = buildType.trim();
  const cleanFlavors = flavorNames.map((item) => item.trim()).filter(Boolean);
  const prefix = cleanFlavors.map((name, index) => (index === 0 ? lowerFirst(name) : capitalize(name))).join('');
  return prefix ? `${prefix}${capitalize(cleanBuildType)}` : lowerFirst(cleanBuildType);
}

export function computeVariants(
  buildTypes: BuildTypeInfo[],
  flavors: FlavorInfo[],
  dimensions: string[]
): VariantOption[] {
  const combos = computeFlavorCombinations(flavors, dimensions);
  const variants: VariantOption[] = [];
  for (const buildType of buildTypes) {
    for (const flavorsForCombo of combos) {
      variants.push({
        name: resolveVariantName(buildType.name, flavorsForCombo),
        buildType: buildType.name,
        flavors: flavorsForCombo
      });
    }
  }
  return variants;
}

export function orderedFlavorNames(
  selectedByDimension: Record<string, string>,
  flavors: FlavorInfo[],
  dimensions: string[]
): string[] {
  return flavorDimensionsOrder(flavors, dimensions)
    .map((dimension) => {
      const selected = selectedByDimension[dimension];
      const options = flavorsInDimension(flavors, dimension);
      if (selected && options.some((item) => item.name === selected)) return selected;
      return options[0]?.name ?? '';
    })
    .filter(Boolean);
}

export function effectiveApplicationId(
  config: ModuleConfig,
  buildTypes: BuildTypeInfo[],
  flavors: FlavorInfo[],
  buildTypeName: string,
  selectedFlavorNames: string[]
): string {
  let value = config.applicationId || config.namespace || '';
  if (!value) return '';
  for (const flavorName of selectedFlavorNames) {
    const flavor = flavors.find((item) => item.name === flavorName);
    value += flavor?.applicationIdSuffix || '';
  }
  const buildType = buildTypes.find((item) => item.name === buildTypeName);
  value += buildType?.applicationIdSuffix || '';
  return value;
}
