import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './helpers.mjs';

const { TerminalController } = await loadTsModule('src/pages/workbench/services/terminalController.ts');
const { createStatePersistence, normalizePersistedState } = await loadTsModule('src/pages/workbench/services/stateStore.ts');
const adb = await loadTsModule('src/pages/workbench/services/adb.ts');

function snapshot() {
  return {
    action: 'build', customTasks: '', extraArgs: '',
    options: { cleanFirst: false, offline: false, noDaemon: false, stacktrace: true, info: false, rerunTasks: false, refreshDependencies: false, testFilter: '', programArgs: '' },
    buildType: 'debug', flavorsByDimension: {}, customVariant: ''
  };
}

function spec(overrides = {}) {
  return {
    label: '打包 APK', kind: 'build', shellCommand: './gradlew assembleDebug', displayCommand: './gradlew assembleDebug',
    projectRoot: '/ws/app', modulePath: ':app', moduleDir: '/ws/app/app', variantName: 'debug',
    expectedTestDirs: [], collectArtifacts: true, snapshot: snapshot(), ...overrides
  };
}

async function waitFor(predicate, timeoutMs = 3000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

function createFakeBridge(pollScript) {
  const calls = { run: [], stop: [], write: [], poll: 0 };
  const tabs = new Map();
  let nextId = 1;
  const bridge = {
    calls,
    tabs,
    terminal: {
      async run(command, options) {
        calls.run.push({ command, options });
        const tabId = `tab-${nextId++}`;
        tabs.set(tabId, { tabId, title: options?.title || '', command, state: 'running', script: pollScript, cursor: 0, stopped: false });
        return { tabId, state: 'running' };
      },
      async poll(tabId, offset) {
        calls.poll += 1;
        const tab = tabs.get(tabId);
        if (!tab) throw new Error('tab missing');
        const step = tab.script[Math.min(tab.cursor, tab.script.length - 1)];
        tab.cursor += 1;
        if (tab.state === 'cancelled') return { output: '', offset, state: 'cancelled', exitCode: undefined, truncated: false };
        if (step.state !== 'running') tab.state = step.state;
        return { output: step.output || '', offset: offset + (step.output || '').length, state: tab.state, exitCode: step.exitCode, truncated: false };
      },
      async stop(tabId) {
        calls.stop.push(tabId);
        const tab = tabs.get(tabId);
        if (tab) tab.state = 'cancelled';
        return { ok: true };
      },
      async write(tabId, text) {
        calls.write.push([tabId, text]);
        return { ok: true };
      },
      async list() {
        return Array.from(tabs.values()).map((tab) => ({ tabId: tab.tabId, title: tab.title, command: tab.command, state: tab.state }));
      }
    },
    log: { async write() { return { ok: true }; } }
  };
  return bridge;
}

test('TerminalController 执行到完成并只触发一次收尾，持久化 active 记录', async () => {
  const bridge = createFakeBridge([
    { state: 'running', output: '> Task :app:assembleDebug\n' },
    { state: 'finished', output: 'BUILD SUCCESSFUL\n', exitCode: 0 }
  ]);
  let persisted;
  const finishes = [];
  const controller = new TerminalController({
    bridge,
    fallbackSnapshot: snapshot,
    onPersistActive: (record) => { persisted = record; },
    onFinish: (info) => { finishes.push(info); }
  });

  assert.equal(await controller.start(spec()), true);
  assert.equal(controller.running, true);
  assert.ok(persisted && persisted.label === '打包 APK');
  await waitFor(() => finishes.length === 1);
  assert.equal(controller.state.status, 'finished');
  assert.equal(controller.state.exitCode, 0);
  assert.match(controller.cleanOutput, /BUILD SUCCESSFUL/);
  assert.equal(finishes[0].record.variantName, 'debug');
  assert.equal(persisted, null);
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(finishes.length, 1);
  controller.dispose();
});

test('TerminalController 支持后续步骤失败、超长命令拒绝与停止/输入', async () => {
  const bridge = createFakeBridge([{ state: 'finished', output: 'OK\n', exitCode: 0 }]);
  const finishes = [];
  const controller = new TerminalController({
    bridge, fallbackSnapshot: snapshot,
    onPersistActive: () => {},
    onFinish: (info) => { finishes.push(info); }
  });
  await controller.start(spec({
    afterSuccess: async () => ({ output: 'adb failed: no device', ok: false })
  }));
  await waitFor(() => finishes.length === 1);
  assert.equal(controller.state.status, 'error');
  assert.match(controller.cleanOutput, /adb failed/);

  const longCmd = 'x'.repeat(4000);
  assert.equal(await controller.start(spec({ shellCommand: longCmd })), false);
  assert.equal(bridge.calls.run.length, 1);

  const runningBridge = createFakeBridge([
    { state: 'running', output: 'wait\n' },
    { state: 'running', output: 'still\n' },
    { state: 'finished', exitCode: 0 }
  ]);
  const c2 = new TerminalController({
    bridge: runningBridge, fallbackSnapshot: snapshot,
    onPersistActive: () => {}, onFinish: () => {}
  });
  await c2.start(spec());
  await waitFor(() => runningBridge.calls.poll >= 1);
  assert.equal(await c2.write('hello'), true);
  await c2.stop();
  assert.equal(runningBridge.calls.stop.length, 1);
  c2.dispose();
});

test('页面销毁不停止后台 Gradle，新实例可通过 restore 接上并拿到完整新输出', async () => {
  const bridge = createFakeBridge([
    { state: 'running', output: 'line1\n' },
    { state: 'running', output: 'line2\n' },
    { state: 'finished', output: 'done\n', exitCode: 0 }
  ]);
  let savedActive = null;
  let firstFinished = 0;
  const c1 = new TerminalController({
    bridge, fallbackSnapshot: snapshot,
    onPersistActive: (r) => { savedActive = r; },
    onFinish: () => { firstFinished += 1; }
  });
  await c1.start(spec());
  await waitFor(() => bridge.calls.poll >= 1);
  const recordAtClose = savedActive;
  c1.dispose();
  assert.equal(bridge.calls.stop.length, 0);
  assert.equal(firstFinished, 0);

  const finishes = [];
  const c2 = new TerminalController({
    bridge, fallbackSnapshot: snapshot,
    onPersistActive: (r) => { savedActive = r; },
    onFinish: (info) => { finishes.push(info); }
  });
  assert.equal(await c2.restore(recordAtClose), true);
  await waitFor(() => finishes.length === 1, 4000);
  assert.equal(c2.state.status, 'finished');
  assert.equal(c2.state.label, '打包 APK');
  assert.match(c2.cleanOutput, /done/);
  assert.equal(bridge.calls.run.length, 1);
  assert.equal(savedActive, null);
  c2.dispose();
});

test('旧任务的 onFinish 后处理未结束时启动新任务，新任务仍正常轮询并完成（无跨代互斥死锁）', async () => {
  const bridge = createFakeBridge([{ state: 'finished', output: 'OK\\n', exitCode: 0 }]);
  let releaseFirstFinish = null;
  let firstEntered = false;
  const finishedLabels = [];
  const controller = new TerminalController({
    bridge,
    fallbackSnapshot: snapshot,
    onPersistActive: () => {},
    onFinish: async (info) => {
      finishedLabels.push(info.record.label);
      if (finishedLabels.length === 1) {
        firstEntered = true;
        await new Promise((resolve) => { releaseFirstFinish = resolve; });
      }
    }
  });

  await controller.start(spec({ label: '任务A' }));
  await waitFor(() => firstEntered);
  assert.equal(controller.state.status, 'finished');

  await controller.start(spec({ label: '任务B' }));
  await waitFor(() => finishedLabels.length === 2, 2000);
  assert.deepEqual(finishedLabels, ['任务A', '任务B']);
  releaseFirstFinish();
  controller.dispose();
});

test('持久化状态校验与 ADB 命令构造拒绝非法输入', () => {
  const normalized = normalizePersistedState({
    selections: {
      '/ok': { projectRoot: '/ok', modulePath: ':app', buildType: 'beta', action: 'hack', options: { offline: true } },
      'bad': { projectRoot: '' }
    },
    presets: [{ id: 1 }, { id: 'p1', projectRoot: '/ok', name: 'Beta', snapshot: { action: 'test' } }],
    deviceTargets: { ws: '127.0.0.1:5555' }
  });
  assert.deepEqual(Object.keys(normalized.selections), ['/ok']);
  assert.equal(normalized.selections['/ok'].action, 'build');
  assert.equal(normalized.selections['/ok'].options.offline, true);
  assert.equal(normalized.presets.length, 1);
  assert.equal(normalized.deviceTargets.ws, '127.0.0.1:5555');

  assert.equal(adb.isValidDeviceAddress('127.0.0.1:40001'), true);
  assert.equal(adb.isValidDeviceAddress('127.0.0.1:40001; rm -rf /'), false);
  const pairCmd = adb.buildAdbConnectCommand('/sdk/adb', '127.0.0.1:40001', "12'34");
  assert.ok(pairCmd.includes("'12'\\''34'"));
  assert.ok(adb.buildAdbDevicesCommand('/sdk/adb', '').includes('devices -l'));
});
