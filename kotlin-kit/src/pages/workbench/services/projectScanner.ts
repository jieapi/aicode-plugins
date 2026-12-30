import type { GradleModule, GradleProject } from '../domain/types';
import type { GradleSnapshot } from './batchFs';
import {
  isAggregatorPluginsFile,
  normalizeGradleModulePath,
  parseProjectNameFromSettings,
  parseSettingsModules
} from '../domain/gradleDsl';
import { buildModuleInfo } from '../domain/modules';
import { basename, isSameOrChild, joinPath, relativeTo } from '../domain/paths';

const ROOT_METADATA = new Set(['.git', '.aicode', '.worktrees', '.DS_Store']);
const MAX_PROJECTS = 20;
const MAX_MODULES_PER_PROJECT = 40;

export function isWorkspaceRootEmpty(entries: Array<{ name: string }> | string[]): boolean {
  const names = entries.map((entry) => (typeof entry === 'string' ? entry : entry.name));
  return names.every((name) => ROOT_METADATA.has(name));
}

interface SnapshotIndex {
  namesByDir: Map<string, Set<string>>;
  dirs: string[];
}

function buildDirIndex(snapshot: GradleSnapshot): SnapshotIndex {
  const root = snapshot.workspaceRoot.replace(/\/+$/, '');
  const namesByDir = new Map<string, Set<string>>();
  const dirs = new Set<string>([root]);

  for (const filePath of snapshot.paths) {
    if (!isSameOrChild(root, filePath) || filePath === root) continue;
    const slash = filePath.lastIndexOf('/');
    const dir = slash > 0 ? filePath.slice(0, slash) : root;
    const name = filePath.slice(slash + 1);
    if (!name) continue;
    if (!namesByDir.has(dir)) namesByDir.set(dir, new Set());
    namesByDir.get(dir)!.add(name);

    let cursor = dir;
    while (cursor && isSameOrChild(root, cursor)) {
      dirs.add(cursor);
      if (cursor === root) break;
      cursor = cursor.slice(0, cursor.lastIndexOf('/')) || root;
    }
  }

  return { namesByDir, dirs: Array.from(dirs) };
}

function depthFrom(root: string, dir: string): number {
  const rel = relativeTo(root, dir);
  return rel ? rel.split('/').filter(Boolean).length : 0;
}

function hasSettings(names?: Set<string>): boolean {
  return Boolean(names && (names.has('settings.gradle.kts') || names.has('settings.gradle')));
}

function hasBuild(names?: Set<string>): boolean {
  return Boolean(names && (names.has('build.gradle.kts') || names.has('build.gradle')));
}

function modulePriority(path: string): number {
  return path === ':app' ? 0 : path === ':' ? 1 : 2;
}

function sortModules<T extends { path: string }>(items: T[]): T[] {
  return items.sort((a, b) => modulePriority(a.path) - modulePriority(b.path) || a.path.localeCompare(b.path));
}

function buildOneProject(projectDir: string, snapshot: GradleSnapshot, index: SnapshotIndex): GradleProject {
  const namesAt = (dir: string) => index.namesByDir.get(dir);
  const rootNames = namesAt(projectDir);

  const settingsFile = rootNames?.has('settings.gradle.kts')
    ? joinPath(projectDir, 'settings.gradle.kts')
    : rootNames?.has('settings.gradle')
      ? joinPath(projectDir, 'settings.gradle')
      : '';
  const settingsContent = settingsFile ? snapshot.files.get(settingsFile) || '' : '';
  const projectName = parseProjectNameFromSettings(settingsContent) || basename(projectDir) || 'project';

  const rootBuildFile = rootNames?.has('build.gradle.kts')
    ? joinPath(projectDir, 'build.gradle.kts')
    : rootNames?.has('build.gradle')
      ? joinPath(projectDir, 'build.gradle')
      : joinPath(projectDir, 'build.gradle.kts');
  const rootBuildExists = snapshot.paths.has(rootBuildFile);
  const rootBuildSource = snapshot.files.get(rootBuildFile) || '';

  const moduleDirToPath = new Map<string, string>();
  const modulePaths = new Map<string, string>();
  for (const spec of parseSettingsModules(settingsContent).modules) {
    const dir = joinPath(projectDir, spec.relativeDir);
    moduleDirToPath.set(dir, spec.path);
    modulePaths.set(spec.path, dir);
  }

  const innerDirs = index.dirs
    .filter((dir) => dir !== projectDir && isSameOrChild(projectDir, dir) && depthFrom(projectDir, dir) <= 4)
    .sort((a, b) => depthFrom(projectDir, a) - depthFrom(projectDir, b) || a.localeCompare(b));

  for (const dir of innerDirs) {
    const names = namesAt(dir);
    if (hasSettings(names)) continue;
    if (!hasBuild(names) || moduleDirToPath.has(dir)) continue;
    const rel = relativeTo(projectDir, dir);
    const mappedPath = normalizeGradleModulePath(`:${rel.replace(/\//g, ':')}`);
    if (!modulePaths.has(mappedPath)) {
      modulePaths.set(mappedPath, dir);
      moduleDirToPath.set(dir, mappedPath);
    }
  }

  const rootHasBuild = rootBuildExists && (!isAggregatorPluginsFile(rootBuildSource) || modulePaths.size === 0);
  if (rootHasBuild) {
    modulePaths.set(':', projectDir);
    moduleDirToPath.set(projectDir, ':');
  }

  const specs = sortModules(Array.from(modulePaths.entries()).map(([path, dir]) => ({ path, dir })))
    .slice(0, MAX_MODULES_PER_PROJECT);

  const modules: GradleModule[] = specs.map((spec) => {
    const names = namesAt(spec.dir);
    const buildFile = names?.has('build.gradle.kts')
      ? joinPath(spec.dir, 'build.gradle.kts')
      : names?.has('build.gradle')
        ? joinPath(spec.dir, 'build.gradle')
        : joinPath(spec.dir, 'build.gradle.kts');
    const module = buildModuleInfo({
      path: spec.path,
      dir: spec.dir,
      buildFile,
      buildSource: snapshot.files.get(buildFile) || '',
      rootBuildSource,
      hasManifest: snapshot.paths.has(joinPath(spec.dir, 'src/main/AndroidManifest.xml'))
    });
    if (spec.path === ':') module.name = projectName;
    return module;
  });

  const wrapperProps = snapshot.files.get(joinPath(projectDir, 'gradle/wrapper/gradle-wrapper.properties')) || '';
  const gradleVersion = wrapperProps.match(/gradle-([0-9]+(?:\.[0-9]+)+)-/)?.[1] || '';
  const hasWrapper = Boolean(rootNames?.has('gradlew')) || snapshot.paths.has(joinPath(projectDir, 'gradlew'));

  return {
    rootPath: projectDir,
    name: projectName,
    hasWrapper,
    hasWrapperJar: snapshot.paths.has(joinPath(projectDir, 'gradle/wrapper/gradle-wrapper.jar')),
    gradleVersion,
    settingsFile: settingsFile || joinPath(projectDir, 'settings.gradle.kts'),
    rootBuildFile,
    isAggregator: rootBuildExists ? isAggregatorPluginsFile(rootBuildSource) : false,
    modules: sortModules(modules)
  };
}

export function projectsFromSnapshot(snapshot: GradleSnapshot): { projects: GradleProject[]; rootAvailable: boolean } {
  const workspaceRoot = snapshot.workspaceRoot.replace(/\/+$/, '');
  const index = buildDirIndex(snapshot);
  const settingsDirs = index.dirs.filter((dir) => depthFrom(workspaceRoot, dir) <= 4 && hasSettings(index.namesByDir.get(dir)));

  const outsideSettings = (dir: string) => !settingsDirs.some((parent) => isSameOrChild(parent, dir));
  const wrapperOnly = index.dirs.filter(
    (dir) =>
      depthFrom(workspaceRoot, dir) <= 4 &&
      index.namesByDir.get(dir)?.has('gradlew') &&
      !hasSettings(index.namesByDir.get(dir)) &&
      outsideSettings(dir)
  );

  const bareBuild = index.dirs.filter(
    (dir) =>
      depthFrom(workspaceRoot, dir) <= 4 &&
      hasBuild(index.namesByDir.get(dir)) &&
      !index.namesByDir.get(dir)?.has('gradlew') &&
      !hasSettings(index.namesByDir.get(dir)) &&
      outsideSettings(dir) &&
      !wrapperOnly.some((parent) => isSameOrChild(parent, dir))
  );

  const rootDirs = Array.from(new Set([...settingsDirs, ...wrapperOnly, ...bareBuild]))
    .sort((a, b) => {
      if (a === workspaceRoot) return -1;
      if (b === workspaceRoot) return 1;
      return a.localeCompare(b);
    })
    .slice(0, MAX_PROJECTS);

  return {
    projects: rootDirs.map((dir) => buildOneProject(dir, snapshot, index)),
    rootAvailable: isWorkspaceRootEmpty(snapshot.rootTopNames)
  };
}
