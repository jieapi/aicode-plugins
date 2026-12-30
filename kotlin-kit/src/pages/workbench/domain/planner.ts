import type {
  ActionId,
  ArtifactItem,
  EnvironmentInfo,
  ExecutionPlan,
  GradleRunOptions,
  ProjectKind,
  RunKind,
  RunnerInfo
} from './types';
import { capitalize } from './modules';
import { relativeTo } from './paths';

export const DEFAULT_RUN_OPTIONS: GradleRunOptions = {
  cleanFirst: false,
  offline: false,
  noDaemon: false,
  stacktrace: true,
  info: false,
  rerunTasks: false,
  refreshDependencies: false,
  testFilter: '',
  programArgs: '',
  installMethod: 'system'
};

export function isValidProjectName(name: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(name);
}

export function isValidGradleTask(name: string): boolean {
  return /^:?[A-Za-z0-9_][A-Za-z0-9_-]*(?::[A-Za-z0-9_][A-Za-z0-9_-]*)*$/.test(name);
}

export function isValidVariantName(name: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name);
}

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function shellWord(value: string): string {
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(value)) return value;
  return shellQuote(value);
}

export function tokenizeArguments(raw: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let hasToken = false;
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '\0') throw new Error('参数包含非法空字符');

    if (quote === "'") {
      if (ch === "'") quote = null;
      else current += ch;
      hasToken = true;
      continue;
    }

    if (quote === '"') {
      if (ch === '"') {
        quote = null;
      } else if (ch === '\\' && i + 1 < raw.length) {
        current += raw[i + 1];
        i += 1;
      } else {
        current += ch;
      }
      hasToken = true;
      continue;
    }

    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      hasToken = true;
      continue;
    }

    if (ch === '\\' && i + 1 < raw.length) {
      current += raw[i + 1];
      i += 1;
      hasToken = true;
      continue;
    }

    current += ch;
    hasToken = true;
  }

  if (quote) throw new Error('附加参数的引号未闭合');
  if (hasToken) tokens.push(current);
  return tokens;
}

export function qualifyModuleTask(modulePath: string, taskName: string): string {
  if (taskName.startsWith(':')) return taskName;
  if (taskName.includes(':')) return `:${taskName}`;
  if (!modulePath || modulePath === ':') return taskName;
  return `${modulePath}:${taskName}`;
}

export interface BuildPlanInput {
  kind: ProjectKind;
  modulePath: string;
  moduleDir: string;
  variantName: string;
  buildTypeName: string;
  action: ActionId;
  customTasks: string;
  extraArgs: string;
  options: GradleRunOptions;
  applicationId: string;
}

function runKindForAction(action: ActionId): RunKind {
  switch (action) {
    case 'build':
    case 'bundle':
    case 'package':
      return 'build';
    case 'install':
    case 'install-run':
      return 'install';
    case 'test':
      return 'test';
    case 'lint':
      return 'lint';
    case 'clean':
      return 'clean';
    default:
      return 'custom';
  }
}

export function buildExecutionPlan(input: BuildPlanInput): ExecutionPlan {
  const isAndroid = input.kind === 'android-app' || input.kind === 'android-lib';
  const isApp = input.kind === 'android-app';
  const variant = input.variantName.trim();
  const capVariant = capitalize(variant);
  let bareTasks: string[] = [];
  let label = '';
  let runKind: RunKind = runKindForAction(input.action);
  let error = '';
  let launchAfterInstall = false;
  let installAfterAssemble = false;
  let expectedTestDirs: string[] = [];
  let collectArtifacts = input.action !== 'clean';
  const installMethod = input.options.installMethod || 'system';
  const postAssembleInstall = installMethod !== 'gradle';

  switch (input.action) {
    case 'build':
      bareTasks = [isAndroid ? `assemble${capVariant}` : 'build'];
      label = isAndroid ? (isApp ? '打包 APK' : '打包 AAR') : '构建项目';
      break;
    case 'install':
      bareTasks = [postAssembleInstall ? `assemble${capVariant}` : `install${capVariant}`];
      label = installMethod === 'shizuku' ? `Shizuku 安装 ${variant}` : postAssembleInstall ? `打包并安装 ${variant}` : `安装 ${variant}`;
      installAfterAssemble = postAssembleInstall;
      if (!isApp) error = '只有 Android 应用模块支持直接安装';
      break;
    case 'install-run':
      bareTasks = [postAssembleInstall ? `assemble${capVariant}` : `install${capVariant}`];
      label = installMethod === 'shizuku' ? `Shizuku 安装并启动 ${variant}` : postAssembleInstall ? `打包并安装 ${variant}` : `安装并启动 ${variant}`;
      launchAfterInstall = !postAssembleInstall;
      installAfterAssemble = postAssembleInstall;
      if (!isApp) error = '只有 Android 应用模块支持安装并启动';
      else if (!postAssembleInstall && !input.applicationId) error = '未识别 applicationId，请改用「安装」动作';
      break;
    case 'bundle':
      bareTasks = [`bundle${capVariant}`];
      label = `生成 Bundle · ${variant}`;
      if (!isApp) error = '只有 Android 应用模块支持 App Bundle';
      break;
    case 'run':
      bareTasks = ['run'];
      label = '运行程序';
      runKind = 'custom';
      if (isAndroid) error = 'Android 运行请使用「安装」或「装并启动」';
      break;
    case 'test':
      bareTasks = [isAndroid ? `test${capVariant}UnitTest` : 'test'];
      label = `单元测试 · ${isAndroid ? variant : 'JVM'}`;
      expectedTestDirs = [bareTasks[0]];
      break;
    case 'lint':
      bareTasks = [isAndroid ? `lint${capVariant}` : 'check'];
      label = isAndroid ? `Lint · ${variant}` : '代码检查';
      break;
    case 'package':
      bareTasks = ['jar'];
      label = '打包 JAR';
      if (isAndroid) error = 'Android 模块请使用「打包」生成 APK 或 AAR';
      break;
    case 'clean':
      bareTasks = ['clean'];
      label = '清理构建目录';
      collectArtifacts = false;
      break;
    case 'custom': {
      const tokens = input.customTasks.trim() ? input.customTasks.trim().split(/\s+/) : [];
      bareTasks = tokens;
      runKind = 'custom';
      label = tokens.length > 0 ? `自定义 · ${tokens.slice(0, 2).join(' ')}${tokens.length > 2 ? ' …' : ''}` : '自定义任务';
      if (tokens.length === 0) error = '请输入至少一个 Gradle 任务';
      if (tokens.length > 16) error = '单次最多执行 16 个自定义任务';
      const invalid = tokens.find((task) => !isValidGradleTask(task));
      if (!invalid && tokens.some((task) => task.length > 200)) error = '单个任务名过长';
      else if (invalid) error = `任务名无效：${invalid}`;
      const dirs = new Set<string>();
      for (const task of tokens) {
        if (!isValidGradleTask(task)) continue;
        const match = task.match(/(?:^|:)(test[A-Za-z0-9_]*)$/);
        if (match) dirs.add(match[1]);
      }
      expectedTestDirs = Array.from(dirs);
      collectArtifacts = tokens.some((task) => /assemble|bundle|jar|install/i.test(task));
      break;
    }
  }

  if (isAndroid && input.action !== 'clean' && input.action !== 'custom' && !isValidVariantName(variant)) {
    error = error || '变体名需以字母或下划线开头，仅含字母、数字和下划线';
  }

  const tasks = bareTasks.map((task) => (input.action === 'custom' ? task : qualifyModuleTask(input.modulePath, task)));

  if (input.options.cleanFirst && input.action !== 'clean') {
    const cleanTask = qualifyModuleTask(input.modulePath, 'clean');
    if (!tasks.some((task) => task === cleanTask || /(^|:)clean$/.test(task))) tasks.unshift(cleanTask);
  }

  const optionTokens: string[] = ['--console=plain'];
  try {
    optionTokens.push(...tokenizeArguments(input.extraArgs));
    if (input.options.offline) optionTokens.push('--offline');
    if (input.options.noDaemon) optionTokens.push('--no-daemon');
    if (input.options.stacktrace) optionTokens.push('--stacktrace');
    if (input.options.info) optionTokens.push('--info');
    if (input.options.rerunTasks) optionTokens.push('--rerun-tasks');
    if (input.options.refreshDependencies) optionTokens.push('--refresh-dependencies');

    const testFilter = input.options.testFilter.trim();
    if (testFilter && (input.action === 'test' || expectedTestDirs.length > 0)) {
      if (/[\r\n\0]/.test(testFilter)) throw new Error('测试过滤器不能包含换行');
      optionTokens.push('--tests', testFilter);
    }

    if (input.action === 'run' && input.options.programArgs.trim()) {
      if (/\0/.test(input.options.programArgs)) throw new Error('程序参数包含非法字符');
      optionTokens.push('--args', input.options.programArgs);
    }
  } catch (caught) {
    error = error || (caught as Error).message;
  }

  return {
    action: input.action,
    runKind,
    label: error && input.action === 'custom' ? label : label || '执行任务',
    tasks,
    optionTokens,
    variantName: variant,
    modulePath: input.modulePath,
    moduleDir: input.moduleDir,
    applicationId: input.applicationId,
    expectedTestDirs,
    collectArtifacts,
    launchAfterInstall: launchAfterInstall && Boolean(input.applicationId),
    installAfterAssemble: installAfterAssemble && !error,
    installMethod,
    valid: !error,
    error
  };
}

export function buildGradleDisplayCommand(plan: ExecutionPlan, runner: RunnerInfo): string {
  const options = plan.optionTokens.map(shellWord).join(' ');
  return `${runner.display} ${plan.tasks.join(' ')}${options ? ` ${options}` : ''}`;
}

export function buildEnvironmentExports(env: EnvironmentInfo): string {
  const statements: string[] = [];
  if (env.javaHome) {
    statements.push(`export JAVA_HOME=${shellQuote(env.javaHome)}`);
    statements.push(`export PATH=${shellQuote(`${env.javaHome}/bin`)}:"$PATH"`);
  }
  if (env.sdkDir) {
    statements.push(`export ANDROID_HOME=${shellQuote(env.sdkDir)}`);
    statements.push(`export ANDROID_SDK_ROOT=${shellQuote(env.sdkDir)}`);
    statements.push(`export PATH=${shellQuote(`${env.sdkDir}/platform-tools`)}:"$PATH"`);
  }
  return statements.length > 0 ? `${statements.join('; ')}; ` : '';
}

export function buildGradleShellCommand(input: {
  rootPath: string;
  runner: RunnerInfo;
  plan: ExecutionPlan;
  env: EnvironmentInfo;
  deviceSerial?: string;
}): string {
  let runnerPart = '';
  if (input.runner.kind === 'wrapper') {
    runnerPart = 'sh ./gradlew';
  } else if (input.runner.binaryPath) {
    runnerPart = shellQuote(input.runner.binaryPath);
  }

  const optionPart = input.plan.optionTokens.map(shellQuote).join(' ');
  const adbConnect = input.deviceSerial && input.deviceSerial.includes(':') && input.env.adbPath
    ? `${shellQuote(input.env.adbPath)} connect ${shellQuote(input.deviceSerial)} >/dev/null 2>&1 || true; `
    : '';
  const serialExport = input.deviceSerial ? `export ANDROID_SERIAL=${shellQuote(input.deviceSerial)}; ` : '';

  if (!runnerPart) return 'echo "未找到可用的 Gradle Wrapper 或 gradle 命令" >&2; exit 1';
  return `cd ${shellQuote(input.rootPath)} && { ${buildEnvironmentExports(input.env)}${serialExport}${adbConnect}${runnerPart} ${input.plan.tasks.map(shellWord).join(' ')}${optionPart ? ` ${optionPart}` : ''}; }`;
}

export function artifactMatchesVariant(artifact: ArtifactItem, variantName: string, moduleDir: string): boolean {
  if (!variantName) return true;
  const rel = relativeTo(moduleDir, artifact.path).toLowerCase();
  const tokens = variantName
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
  const compactVariant = variantName.toLowerCase().replace(/[^a-z0-9]/g, '');
  const compactRel = rel.replace(/[^a-z0-9]/g, '');
  return (tokens.length > 0 && tokens.every((token) => rel.includes(token))) || compactRel.includes(compactVariant);
}

export function isActionSupported(kind: ProjectKind, action: ActionId): boolean {
  if (action === 'custom' || action === 'clean') return true;
  if (kind === 'android-app') {
    return ['build', 'install', 'install-run', 'bundle', 'test', 'lint'].includes(action);
  }
  if (kind === 'android-lib') {
    return ['build', 'test', 'lint'].includes(action);
  }
  if (kind === 'kotlin-jvm' || kind === 'java-jvm') {
    return ['build', 'test', 'package', 'lint'].includes(action) || (kind === 'kotlin-jvm' && action === 'run');
  }
  return ['build', 'test', 'lint'].includes(action);
}

export function projectKindLabel(kind: ProjectKind): string {
  switch (kind) {
    case 'android-app':
      return 'Android App';
    case 'android-lib':
      return 'Android Library';
    case 'kotlin-jvm':
      return 'Kotlin JVM';
    case 'java-jvm':
      return 'Java';
    default:
      return 'Gradle';
  }
}
