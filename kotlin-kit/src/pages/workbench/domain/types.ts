export type ProjectKind = 'android-app' | 'android-lib' | 'kotlin-jvm' | 'java-jvm' | 'unknown';
export type TemplateKind = 'android' | 'app' | 'library';
export type ActiveTab = 'build' | 'artifacts' | 'project';

export type ActionId =
  | 'build'
  | 'install'
  | 'install-run'
  | 'bundle'
  | 'run'
  | 'test'
  | 'lint'
  | 'package'
  | 'clean'
  | 'custom';

export type RunKind = 'build' | 'test' | 'lint' | 'install' | 'clean' | 'sync' | 'device' | 'custom';

export interface BuildTypeInfo {
  name: string;
  baseType?: string;
  applicationIdSuffix?: string;
  versionNameSuffix?: string;
  minifyEnabled?: boolean;
  debuggable?: boolean;
  implicit?: boolean;
}

export interface FlavorInfo {
  name: string;
  dimension: string;
  applicationIdSuffix?: string;
}

export interface ModuleConfig {
  applicationId?: string;
  namespace?: string;
  compileSdk?: string;
  minSdk?: string;
  targetSdk?: string;
  versionName?: string;
  versionCode?: string;
  kotlinVersion?: string;
  agpVersion?: string;
  jvmTarget?: string;
  mainClass?: string;
}

export interface GradleModule {
  path: string;
  dir: string;
  name: string;
  buildFile: string;
  kind: ProjectKind;
  isKotlinDsl: boolean;
  plugins: string[];
  buildTypes: BuildTypeInfo[];
  flavors: FlavorInfo[];
  flavorDimensions: string[];
  config: ModuleConfig;
}

export interface GradleProject {
  rootPath: string;
  name: string;
  hasWrapper: boolean;
  hasWrapperJar: boolean;
  gradleVersion: string;
  settingsFile: string;
  rootBuildFile: string;
  isAggregator: boolean;
  modules: GradleModule[];
}

export interface VariantOption {
  name: string;
  buildType: string;
  flavors: string[];
}

export type InstallMethod = 'system' | 'shizuku' | 'gradle';

export interface GradleRunOptions {
  cleanFirst: boolean;
  offline: boolean;
  noDaemon: boolean;
  stacktrace: boolean;
  info: boolean;
  rerunTasks: boolean;
  refreshDependencies: boolean;
  testFilter: string;
  programArgs: string;
  installMethod: InstallMethod;
}

export interface RunnerInfo {
  kind: 'wrapper' | 'system' | 'cached' | 'missing';
  command: string;
  display: string;
  binaryPath?: string;
}

export interface ExecutionPlan {
  action: ActionId;
  runKind: RunKind;
  label: string;
  tasks: string[];
  optionTokens: string[];
  variantName: string;
  modulePath: string;
  moduleDir: string;
  applicationId: string;
  expectedTestDirs: string[];
  collectArtifacts: boolean;
  launchAfterInstall: boolean;
  installAfterAssemble: boolean;
  installMethod: InstallMethod;
  valid: boolean;
  error: string;
}

export interface DiagnosticItem {
  severity: 'error' | 'warning';
  filePath: string;
  location: string;
  line: string;
  column?: string;
  message: string;
}

export interface FailedTest {
  name: string;
  message: string;
  location?: string;
}

export interface TestReport {
  total: number;
  passed: number;
  failures: number;
  errors: number;
  skipped: number;
  suites: number;
  failed: FailedTest[];
}

export interface ArtifactItem {
  path: string;
  dir: string;
  name: string;
  extension: string;
  kindLabel: string;
  size: number;
  mtimeMs: number;
}

export interface DeviceItem {
  serial: string;
  state: string;
  model?: string;
  product?: string;
}

export interface EnvironmentInfo {
  javaPresent: boolean;
  javaVersionLine: string;
  javaMajor: number | null;
  javaHome: string;
  sdkDir: string;
  platforms: string[];
  buildTools: string[];
  adbPath: string;
  systemGradle: string;
  cachedGradle: string;
  arch: string;
  isArm64: boolean;
  hasAapt2Override: boolean;
  localSdkDir: string;
  hasLocalProperties: boolean;
}

export interface TaskInfo {
  name: string;
  description: string;
}

export interface SavedPreset {
  id: string;
  projectRoot: string;
  modulePath: string;
  name: string;
  variantLabel: string;
  snapshot: PlanSnapshot;
  createdAt: number;
}

export interface PlanSnapshot {
  action: ActionId;
  customTasks: string;
  extraArgs: string;
  options: GradleRunOptions;
  buildType: string;
  flavorsByDimension: Record<string, string>;
  customVariant: string;
}

export interface HistoryItem {
  id: string;
  projectRoot: string;
  modulePath: string;
  label: string;
  command: string;
  status: 'finished' | 'error' | 'cancelled';
  exitCode: number | null;
  durationMs: number | null;
  finishedAt: number;
  summary: string;
  snapshot: PlanSnapshot;
}

export interface ActiveRunRecord {
  tabId: string;
  projectRoot: string;
  modulePath: string;
  moduleDir: string;
  variantName: string;
  label: string;
  displayCommand: string;
  command: string;
  kind: RunKind;
  startedAt: number;
  expectedTestDirs: string[];
  collectArtifacts: boolean;
  snapshot: PlanSnapshot;
}

export interface UndoRecord {
  label: string;
  path: string;
  existed: boolean;
  previousContent: string;
  expectedContent: string;
}

export interface ProjectSelection {
  projectRoot: string;
  modulePath: string;
  buildType: string;
  flavorsByDimension: Record<string, string>;
  customVariant: string;
  action: ActionId;
  customTasks: string;
  extraArgs: string;
  options: GradleRunOptions;
}

export interface PersistedState {
  version: 1;
  selections: Record<string, ProjectSelection>;
  presets: SavedPreset[];
  history: HistoryItem[];
  deviceTargets: Record<string, string>;
  activeRun: ActiveRunRecord | null;
}

export interface BuildTypeSpec {
  name: string;
  baseType: string;
  applicationIdSuffix: string;
  versionNameSuffix: string;
  matchingFallbacks: string[];
  minify: boolean;
  debuggable: boolean;
}

export interface AddBuildTypeResult {
  ok: boolean;
  content: string;
  snippet: string;
  error: string;
}
