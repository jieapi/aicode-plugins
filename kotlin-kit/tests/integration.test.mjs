import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile, execSync, spawn } from 'node:child_process';
import { watch } from 'vue';
import { loadTsModule } from './helpers.mjs';

const batch = await loadTsModule('src/pages/workbench/services/batchFs.ts');
const { useFeedback } = await loadTsModule('src/pages/workbench/composables/useFeedback.ts');
const { useProjects } = await loadTsModule('src/pages/workbench/composables/useProjects.ts');
const { useEnvironment } = await loadTsModule('src/pages/workbench/composables/useEnvironment.ts');
const { useBuildConfig } = await loadTsModule('src/pages/workbench/composables/useBuildConfig.ts');
const { useOutputs } = await loadTsModule('src/pages/workbench/composables/useOutputs.ts');
const { useDevices } = await loadTsModule('src/pages/workbench/composables/useDevices.ts');
const { useExecution } = await loadTsModule('src/pages/workbench/composables/useExecution.ts');
const { useBuildTypeCreator } = await loadTsModule('src/pages/workbench/composables/useBuildTypeCreator.ts');
const { useCreateProject } = await loadTsModule('src/pages/workbench/composables/useCreateProject.ts');
const { useFileActions } = await loadTsModule('src/pages/workbench/composables/useFileActions.ts');
const { createStatePersistence } = await loadTsModule('src/pages/workbench/services/stateStore.ts');
const { deliverPromptToChat } = await loadTsModule('src/pages/workbench/services/chatDraft.ts');
const { createConfigWatcher } = await loadTsModule('src/pages/workbench/services/configWatcher.ts');

const WORKSPACE = '/root/workspace';
const CONTEXT = { contextKey: 'integration-ctx' };
const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kk-state-test-'));

function createBridge() {
  const virtualFiles = new Map();
  const deleted = new Set();
  const toasts = [];
  const drafts = [];
  const tabs = new Map();
  let tabSeq = 1;
  let closed = 0;
  let fsCalls = 0;

  let env = { ...process.env };
  try {
    const profileEnv = execSync('/bin/sh -c ". /etc/profile.d/aicode-android.sh >/dev/null 2>&1; env"', { encoding: 'utf8' });
    for (const line of profileEnv.split('\n')) {
      const i = line.indexOf('=');
      if (i > 0) env[line.slice(0, i)] = line.slice(i + 1);
    }
  } catch { /* fallback */ }

  function mapPath(p) {
    return p.startsWith('data://') ? path.join(stateDir, p.slice('data://'.length)) : path.posix.normalize(p);
  }

  async function listDir(dir) {
    const map = new Map();
    try {
      for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
        if (!deleted.has(path.join(dir, e.name))) map.set(e.name, { name: e.name, isDir: e.isDirectory(), size: 0 });
      }
    } catch { /* overlay only */ }
    const prefix = dir.endsWith('/') ? dir : `${dir}/`;
    for (const [key, content] of virtualFiles) {
      if (!key.startsWith(prefix)) continue;
      const rel = key.slice(prefix.length);
      if (!rel) continue;
      const seg = rel.split('/')[0];
      if (deleted.has(prefix + seg)) continue;
      const directFile = !rel.includes('/');
      const prev = map.get(seg);
      map.set(seg, { name: seg, isDir: prev ? prev.isDir : !directFile, size: prev ? prev.size : (directFile ? Buffer.byteLength(content) : 0) });
    }
    return Array.from(map.values());
  }

  function hasChildren(dir) {
    const prefix = dir.endsWith('/') ? dir : `${dir}/`;
    for (const key of virtualFiles.keys()) if (key.startsWith(prefix)) return true;
    return false;
  }

  function bash(command, options = {}) {
    return new Promise((resolve) => {
      execFile('/bin/sh', ['-c', command], {
        cwd: WORKSPACE, env,
        timeout: (options?.timeout || 30) * 1000,
        maxBuffer: 8 * 1024 * 1024
      }, (error, stdout, stderr) => {
        resolve({
          output: String(stdout || '') + String(stderr || ''),
          exitCode: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
          truncated: false
        });
      });
    });
  }

  const bridge = {
    context: async () => ({
      pluginId: 'jieapi.kotlin-kit', pageId: 'test', version: '2.0.0', languageTag: 'zh-CN',
      theme: 'light', workspaceName: 'workspace', contextKey: CONTEXT.contextKey, visible: true,
      workspace: WORKSPACE, home: '/root', dataDir: stateDir
    }),
    toast: async (m) => { toasts.push(String(m)); return { ok: true }; },
    ui: {
      close: async () => { closed += 1; return { ok: true }; },
      setOverlay: async () => ({ ok: true }),
      onBack: async () => async () => {}
    },
    events: { on: () => () => {} },
    clipboard: { write: async () => ({ ok: true }), read: async () => ({ text: '' }) },
    chat: { setDraft: async (text) => { drafts.push(text); return { accepted: true, sessionId: 's1' }; } },
    log: { write: async () => ({ ok: true }) },
    fs: {
      async list(dir) {
        fsCalls += 1;
        const p = mapPath(dir);
        return { entries: await listDir(p) };
      },
      async read(filePath) {
        fsCalls += 1;
        const p = mapPath(filePath);
        let content;
        if (p.startsWith(stateDir)) content = await fsp.readFile(p, 'utf8');
        else if (virtualFiles.has(p)) content = virtualFiles.get(p).toString('utf8');
        else if (deleted.has(p)) throw new Error('ENOENT ' + p);
        else content = await fsp.readFile(p, 'utf8');
        return { content, size: Buffer.byteLength(content) };
      },
      async stat(filePath) {
        fsCalls += 1;
        const p = mapPath(filePath);
        if (p.startsWith(stateDir)) {
          const st = await fsp.stat(p).catch(() => null);
          return { exists: Boolean(st), isDir: Boolean(st?.isDirectory()), size: st?.size || 0 };
        }
        if (virtualFiles.has(p)) return { exists: true, isDir: false, size: Buffer.byteLength(virtualFiles.get(p)) };
        if (!deleted.has(p) && hasChildren(p)) return { exists: true, isDir: true, size: 0 };
        const st = await fsp.stat(p).catch(() => null);
        return { exists: Boolean(st && !deleted.has(p)), isDir: Boolean(st?.isDirectory()), size: st?.size || 0 };
      },
      async write(filePath, content) {
        fsCalls += 1;
        const p = mapPath(filePath);
        if (p.startsWith(stateDir)) {
          await fsp.mkdir(path.dirname(p), { recursive: true });
          await fsp.writeFile(p, content, 'utf8');
        } else {
          virtualFiles.set(p, String(content));
          deleted.delete(p);
        }
      },
      async writeBinary(filePath, base64) {
        fsCalls += 1;
        const p = mapPath(filePath);
        const buf = Buffer.from(base64, 'base64');
        if (p.startsWith(stateDir)) {
          await fsp.mkdir(path.dirname(p), { recursive: true });
          await fsp.writeFile(p, buf);
        } else {
          virtualFiles.set(p, buf);
          deleted.delete(p);
        }
      },
      async mkdir() {},
      async delete(filePath) {
        fsCalls += 1;
        const p = mapPath(filePath);
        for (const key of Array.from(virtualFiles.keys())) {
          if (key === p || key.startsWith(p + '/')) virtualFiles.delete(key);
        }
        deleted.add(p);
      },
      async watch() { return async () => {}; }
    },
    bash,
    terminal: {
      async run(command, options) {
        const tabId = `t-${tabSeq++}`;
        const child = spawn('/bin/sh', ['-c', command], { cwd: WORKSPACE, env, stdio: ['pipe', 'pipe', 'pipe'] });
        const tab = { tabId, title: options?.title || command.slice(0, 40), command, child, buffer: '', base: 0, end: 0, state: 'running', exitCode: undefined, stopped: false };
        const append = (chunk) => {
          const s = chunk.toString('utf8');
          tab.buffer += s;
          tab.end += s.length;
          if (tab.buffer.length > 128 * 1024) {
            const drop = tab.buffer.length - 128 * 1024;
            tab.buffer = tab.buffer.slice(drop);
            tab.base += drop;
          }
        };
        child.stdout.on('data', append);
        child.stderr.on('data', append);
        child.on('error', (err) => { append(Buffer.from(`\nspawn error: ${err.message}\n`)); tab.state = 'finished'; tab.exitCode = 1; });
        child.on('close', (code) => {
          tab.state = tab.stopped ? 'cancelled' : 'finished';
          tab.exitCode = tab.stopped ? undefined : (code ?? 1);
        });
        tabs.set(tabId, tab);
        return { tabId, state: 'running' };
      },
      async poll(tabId, offset) {
        const t = tabs.get(tabId);
        const from = Math.max(t.base, offset || 0);
        return { output: t.buffer.slice(from - t.base), offset: t.end, state: t.state, exitCode: t.exitCode, truncated: t.base > 0 };
      },
      async stop(tabId) {
        const t = tabs.get(tabId);
        if (t) {
          t.stopped = true;
          try { t.child.kill('SIGINT'); } catch { /* exited */ }
          setTimeout(() => { if (t.state === 'running') { try { t.child.kill('SIGKILL'); } catch { /* noop */ } } }, 2000);
        }
        return { ok: true };
      },
      async write(tabId, text) {
        const t = tabs.get(tabId);
        if (t?.child.stdin.writable) t.child.stdin.write(text + '\n');
        return { ok: true };
      },
      async list() {
        return Array.from(tabs.values()).map((t) => ({ tabId: t.tabId, title: t.title, command: t.command, state: t.state }));
      }
    }
  };

  return {
    bridge,
    tabs,
    toasts, drafts, virtualFiles, deleted,
    get closed() { return closed; },
    get fsCalls() { return fsCalls; },
    resetFsCalls() { fsCalls = 0; },
    cleanup() {
      for (const tab of tabs.values()) {
        try { tab.child.kill('SIGKILL'); } catch { /* noop */ }
      }
    }
  };
}

function makeOverlaySnapshot(mock) {
  const script = batch.buildIndexScript(WORKSPACE, 6);
  const out = execSync(script, { shell: '/bin/sh', encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const parsed = batch.parseIndexOutput(out);
  const paths = new Set(parsed.items.map((i) => i.path).filter((p) => !mock.deleted.has(p)));
  const files = new Map();
  for (const item of parsed.items) {
    if (!batch.isConfigTextPath(item.path) || mock.deleted.has(item.path)) continue;
    if (mock.virtualFiles.has(item.path)) files.set(item.path, mock.virtualFiles.get(item.path).toString('utf8'));
    else files.set(item.path, fs.readFileSync(item.path, 'utf8'));
  }
  const rootNames = new Set(parsed.rootTopNames);
  for (const [p, content] of mock.virtualFiles) {
    if (p.startsWith(WORKSPACE + '/')) {
      paths.add(p);
      const rel = p.slice(WORKSPACE.length + 1);
      rootNames.add(rel.split('/')[0]);
      if (batch.isConfigTextPath(p)) files.set(p, content.toString('utf8'));
    }
  }
  return { workspaceRoot: WORKSPACE, rootTopNames: Array.from(rootNames), paths, sizes: new Map(), files };
}

function waitReactive(predicate, label = 'condition', timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { stop(); reject(new Error(`Timed out waiting for: ${label}`)); }, timeoutMs);
    const stop = watch(predicate, (ok) => {
      if (ok) {
        clearTimeout(timer);
        stop();
        resolve(true);
      }
    }, { immediate: true, flush: 'sync' });
    if (predicate()) {
      clearTimeout(timer);
      stop();
      resolve(true);
    }
  });
}

test('集成：组合函数 + 真实文件系统 + 真实 kotlin-app / android-app 全链路', { timeout: 180000 }, async (t) => {
  assert.equal(fs.existsSync(`${WORKSPACE}/kotlin-app`), true);
  assert.equal(fs.existsSync(`${WORKSPACE}/android-app`), true);
  const mock = createBridge();
  const { bridge } = mock;
  const scope = (await import('vue')).effectScope();

  const parts = scope.run(() => {
    const feedback = useFeedback(bridge);
    const persistence = createStatePersistence(bridge, () => CONTEXT.contextKey);
    const getContext = () => ({
      workspace: WORKSPACE, workspaceName: 'workspace', contextKey: CONTEXT.contextKey, home: '/root', dataDir: stateDir
    });
    const projects = useProjects(bridge, getContext, persistence, feedback);
    const environment = useEnvironment({
      bridge, getContext, getProject: () => projects.selected.value, getModule: () => projects.selectedModule.value, feedback
    });
    const config = useBuildConfig({
      getProjectRoot: () => projects.selectedRoot.value,
      getProject: () => projects.selected.value,
      getModule: () => projects.selectedModule.value,
      getEnv: () => environment.env.value,
      persistence, feedback
    });
    let runningFn = () => false;
    const outputs = useOutputs({
      bridge, getContext, getProjectRoot: () => projects.selectedRoot.value,
      getModule: () => projects.selectedModule.value, getVariantName: () => config.resolvedVariantName.value,
      getProjects: () => projects.list.value, isRunning: () => runningFn(), feedback
    });
    const devices = useDevices({
      bridge, getContext, getAdbPath: () => environment.env.value.adbPath,
      getPackageName: () => config.effectivePackage.value, persistence, feedback
    });
    const execution = useExecution({
      bridge, getContext, persistence, projects, envState: environment, config, outputs, devices, feedback,
      goToProjectTab: () => {}
    });
    runningFn = () => execution.running.value;
    const watcher = createConfigWatcher(bridge, () => {});

    const applyOverlayToProjects = (forceRoot) => {
      projects.applySnapshot(makeOverlaySnapshot(mock), forceRoot ? { forceRoot, silent: true } : { silent: true });
      projects.initialLoading.value = false;
    };

    const fileActions = useFileActions({
      bridge, getContext, markInternalWrite: watcher.markInternalWrite,
      onFilesChanged: async () => { applyOverlayToProjects(); config.reconcile(); },
      feedback
    });
    const buildTypeCreator = useBuildTypeCreator({
      bridge, getContext, getModule: () => projects.selectedModule.value,
      markInternalWrite: watcher.markInternalWrite,
      onApplied: async (name) => {
        applyOverlayToProjects();
        config.selectBuildType(name);
        config.reconcile();
      },
      feedback
    });
    const createFlow = useCreateProject({
      bridge, getContext, getSdkDir: () => environment.env.value.sdkDir,
      markInternalWrite: watcher.markInternalWrite,
      onCreated: async (rootPath) => {
        applyOverlayToProjects(rootPath);
        config.restoreSaved(persistence.state.selections[rootPath]);
        config.reconcile();
      },
      feedback
    });

    return { feedback, persistence, projects, environment, config, outputs, devices, execution, fileActions, buildTypeCreator, createFlow, watcher };
  });

  t.after(() => {
    parts.execution.dispose();
    parts.outputs.dispose();
    parts.watcher.dispose();
    scope.stop();
    mock.cleanup();
    fs.rmSync(stateDir, { recursive: true, force: true });
  });

  await persistenceInit(parts.persistence);
  await parts.environment.refresh(true);
  assert.equal(parts.environment.env.value.javaMajor, 21);
  assert.equal(parts.environment.env.value.sdkDir, '/root/android/sdk');

  mock.resetFsCalls();
  await parts.projects.refresh({ silent: true });
  assert.equal(mock.fsCalls, 0, '项目扫描应完全走批量 bash，零 fs RPC');
  const rootPaths = parts.projects.list.value.map((p) => p.rootPath);
  assert.ok(rootPaths.includes(`${WORKSPACE}/kotlin-app`));
  assert.ok(rootPaths.includes(`${WORKSPACE}/android-app`));

  const androidRoot = `${WORKSPACE}/android-app`;
  const androidScriptPath = `${androidRoot}/app/build.gradle.kts`;
  const realAndroidScriptBefore = fs.readFileSync(androidScriptPath, 'utf8');
  // beta 构建类型只注入内存 overlay，不依赖也不修改用户磁盘上的 android-app
  const betaBlock = [
    'buildTypes {',
    '    create("beta") {',
    '        initWith(getByName("release"))',
    '        applicationIdSuffix = ".beta"',
    '        versionNameSuffix = "-beta"',
    '        matchingFallbacks += "release"',
    '    }'
  ].join('\n');
  const overlayScript = realAndroidScriptBefore.includes('"beta"')
    ? realAndroidScriptBefore
    : realAndroidScriptBefore.replace(/buildTypes\s*\{/, betaBlock);
  mock.virtualFiles.set(androidScriptPath, overlayScript);
  parts.projects.applySnapshot(makeOverlaySnapshot(mock), { silent: true });
  assert.equal(fs.readFileSync(androidScriptPath, 'utf8'), realAndroidScriptBefore, 'overlay 注入不得写真实磁盘');

  parts.projects.selectProject(androidRoot);
  parts.projects.selectModule(':app');
  parts.config.restoreSaved(parts.persistence.state.selections[androidRoot]);
  assert.equal(parts.projects.selectedModule.value.kind, 'android-app');
  assert.deepEqual(parts.config.availableBuildTypes.value.map((b) => b.name), ['debug', 'release', 'beta']);

  parts.config.selectBuildType('beta');
  assert.equal(parts.config.resolvedVariantName.value, 'beta');
  assert.equal(parts.config.effectivePackage.value, 'com.example.app.beta');
  assert.deepEqual(parts.config.plan.value.tasks, [':app:assembleBeta']);
  parts.config.setAction('test');
  assert.deepEqual(parts.config.plan.value.tasks, [':app:testBetaUnitTest']);
  assert.deepEqual(parts.config.plan.value.expectedTestDirs, ['testBetaUnitTest']);
  assert.equal(parts.config.plan.value.valid, true);

  // buildType 创建与撤销
  await parts.buildTypeCreator.open('beta');
  const addedName = parts.buildTypeCreator.form.name;
  assert.notEqual(addedName, 'beta');
  assert.equal(parts.buildTypeCreator.preview.value.ok, true, parts.buildTypeCreator.preview.value.error);
  await parts.buildTypeCreator.submit();
  assert.equal(parts.buildTypeCreator.form.error, '');
  assert.ok(parts.config.availableBuildTypes.value.some((b) => b.name === addedName), JSON.stringify({
    addedName,
    virtualHas: mock.virtualFiles.has(`${androidRoot}/app/build.gradle.kts`),
    virtualTail: String(mock.virtualFiles.get(`${androidRoot}/app/build.gradle.kts`) || '').slice(-700),
    moduleTypes: parts.projects.selectedModule.value?.buildTypes?.map((b) => b.name),
    configBuildType: parts.config.buildType.value,
    refreshing: parts.projects.refreshing.value
  }, null, 2));
  assert.equal(parts.config.buildType.value, addedName);
  assert.ok(parts.feedback.undoRecord.value);

  await parts.fileActions.undoLastWrite();
  parts.config.reconcile();
  assert.equal(parts.config.availableBuildTypes.value.some((b) => b.name === addedName), false);
  assert.equal(parts.feedback.undoRecord.value, null);

  // 新建 Android 项目（全部写入 overlay）
  await parts.createFlow.open('android');
  parts.createFlow.form.name = 'kt-overlay-demo';
  parts.createFlow.form.packageName = 'com.example.overlay';
  const created = await parts.createFlow.submit(['36']);
  assert.equal(created, true, parts.createFlow.form.error);
  const createdProject = parts.projects.list.value.find((p) => p.name === 'kt-overlay-demo');
  assert.ok(createdProject);
  assert.deepEqual(createdProject.modules.map((m) => m.path), [':app']);
  assert.equal(createdProject.modules[0].kind, 'android-app');
  assert.deepEqual(createdProject.modules[0].buildTypes.map((b) => b.name), ['debug', 'release']);
  assert.match(mock.virtualFiles.get(`${WORKSPACE}/kt-overlay-demo/local.properties`).toString(), /sdk\.dir=\/root\/android\/sdk/);
  assert.equal(fs.existsSync(`${WORKSPACE}/kt-overlay-demo`), false, 'overlay must not write real workspace');

  // 文件编辑器写入只发生在 overlay，真实磁盘脚本保持不变
  const scriptPath = androidScriptPath;
  await parts.fileActions.openFile(scriptPath, 'app build');
  const originalScript = parts.fileActions.fileEditor.content;
  parts.fileActions.fileEditor.content = originalScript + '\n// edited by test\n';
  await parts.fileActions.saveFile();
  assert.match(mock.virtualFiles.get(scriptPath).toString(), /edited by test/);
  assert.equal(fs.readFileSync(scriptPath, 'utf8'), realAndroidScriptBefore);

  // 切回工作区真实 kotlin-app，跑真实 Gradle test
  const realRoot = `${WORKSPACE}/kotlin-app`;
  parts.projects.selectProject(realRoot);
  parts.projects.selectModule(':');
  parts.config.restoreSaved(undefined);
  assert.equal(parts.projects.selectedModule.value.kind, 'kotlin-jvm');
  parts.config.setAction('test');
  parts.config.options.offline = true;
  const startOk = await parts.execution.startRun();
  assert.equal(startOk, true);
  await waitReactive(() => !parts.execution.running.value, 'kotlin-app test run', 90000);
  assert.equal(parts.execution.state.status, 'finished', parts.execution.cleanOutput().slice(-2500));
  await waitReactive(() => parts.outputs.testReport.value && parts.outputs.testReport.value.total >= 1 && !parts.outputs.testsLoading.value, 'kotlin-app junit report');
  assert.equal(parts.outputs.testReport.value.passed, 1);
  assert.ok(parts.outputs.artifacts.value.some((a) => a.name === 'kotlin-app.jar'));
  assert.equal(parts.persistence.state.history.length >= 1, true);

  // 同步真实 Gradle 任务列表
  const syncOk = await parts.execution.syncTasks();
  assert.equal(syncOk, true);
  try {
    await waitReactive(() => !parts.execution.taskSyncing.value && parts.config.selectedTasks.value.length > 0, 'kotlin-app tasks sync', 20000);
  } catch (e) {
    throw new Error(e.message + '\nSTATE=' + JSON.stringify({
      status: parts.execution.state.status,
      kind: parts.execution.state.kind,
      label: parts.execution.state.label,
      outputTail: parts.execution.cleanOutput().slice(-1500),
      selectedRoot: parts.projects.selectedRoot.value,
      selectedModulePath: parts.projects.selectedModulePath.value,
      selectedTasksCount: parts.config.selectedTasks.value.length,
      taskMapKeys: Object.keys(parts.config.tasksByModule),
      tabs: Array.from(mock.tabs.values()).map((t) => ({
        id: t.tabId, command: t.command, childExitCode: t.child.exitCode, signal: t.child.signalCode,
        state: t.state, exitCode: t.exitCode, bufferLen: t.buffer.length, end: t.end, base: t.base, buffer: t.buffer.slice(-400)
      }))
    }, null, 2));
  }
  const taskNames = parts.config.selectedTasks.value.map((t) => t.name);
  for (const expected of ['assemble', 'build', 'jar', 'test', 'clean']) assert.ok(taskNames.includes(expected), `missing task ${expected}`);

  // 自定义任务执行
  parts.config.chooseTask('jar');
  assert.equal(parts.config.customTasks.value, 'jar');
  const beforeRuns = parts.persistence.state.history.length;
  assert.equal(await parts.execution.startRun(), true);
  await waitReactive(() => !parts.execution.running.value && parts.persistence.state.history.length > beforeRuns, 'custom jar history');
  assert.equal(parts.execution.state.status, 'finished', parts.execution.cleanOutput().slice(-1500));

  assert.equal(fs.readFileSync(scriptPath, 'utf8'), realAndroidScriptBefore, 'android-app 全程只走 overlay，真实脚本不得被修改');

  // 自定义 test 任务在真实 kotlin-app 上执行并自动汇总 JUnit 报告（不依赖 android-app 磁盘变体或预存报告）
  assert.equal(parts.projects.selectedRoot.value, realRoot);
  parts.config.setAction('custom');
  parts.config.chooseTask('test');
  assert.equal(parts.config.customTasks.value, 'test');
  assert.deepEqual(parts.config.plan.value.expectedTestDirs, ['test']);
  parts.outputs.testReport.value = null;
  const beforeCustomTest = parts.persistence.state.history.length;
  assert.equal(await parts.execution.startRun(), true);
  await waitReactive(() => !parts.execution.running.value && parts.persistence.state.history.length > beforeCustomTest, 'custom test run');
  assert.equal(parts.execution.state.status, 'finished', parts.execution.cleanOutput().slice(-2000));
  await waitReactive(() => parts.outputs.testReport.value && parts.outputs.testReport.value.total >= 1 && !parts.outputs.testsLoading.value, 'custom test junit report');
  assert.ok(parts.outputs.testReport.value.passed >= 1);

  // AI 修复草稿通过 chat.setDraft 交付且不自动发送
  await deliverPromptToChat(bridge, 'test prompt', 'session-1', 'ok');
  assert.deepEqual(mock.drafts, ['test prompt']);
  assert.equal(mock.closed, 1);

  // 状态持久化落盘与重新加载
  await parts.persistence.flush();
  const persistence2 = createStatePersistence(bridge, () => CONTEXT.contextKey);
  await persistence2.load();
  assert.ok(persistence2.state.history.length >= 2);
  assert.ok(Object.keys(persistence2.state.selections).includes(realRoot));
});

async function persistenceInit(persistence) {
  await persistence.load();
}
