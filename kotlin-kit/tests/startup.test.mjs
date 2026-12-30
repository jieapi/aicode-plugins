import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createRenderer, h, nextTick, watch } from 'vue';
import { loadTsModule } from './helpers.mjs';

const { fetchGradleSnapshot } = await loadTsModule('src/pages/workbench/services/batchFs.ts');
const { createWorkbench } = await loadTsModule('src/pages/workbench/workbench.ts');

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('模拟高延迟远程通道：扫描零 fs RPC，常规多模块项目只需极少量 bash 调用且快速完成', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kk-remote-scan-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // 12 个模块的多模块 Gradle 工程
  fs.mkdirSync(tmp, { recursive: true });
  fs.writeFileSync(path.join(tmp, 'settings.gradle.kts'), `rootProject.name = "BigRemote"\ninclude(${Array.from({ length: 12 }, (_, i) => `":m${i}"`).join(', ')})\n`);
  fs.writeFileSync(path.join(tmp, 'build.gradle.kts'), 'plugins { kotlin("jvm") version "2.1.0" apply false }\n');
  fs.writeFileSync(path.join(tmp, 'gradlew'), '#!/bin/sh\n');
  fs.mkdirSync(path.join(tmp, 'gradle/wrapper'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'gradle/wrapper/gradle-wrapper.properties'), 'distributionUrl=x/gradle-8.10.2-bin.zip\n');
  for (let i = 0; i < 12; i += 1) {
    const dir = path.join(tmp, `m${i}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'build.gradle.kts'), `plugins { kotlin("jvm") }\ndependencies { implementation("org.jetbrains.kotlin:kotlin-stdlib:2.1.0") }\n// 模块 ${i} 注释\n`);
  }

  const RTT_MS = 40;
  let bashCalls = 0;
  let fsCalls = 0;
  const bridge = {
    bash(command, options) {
      bashCalls += 1;
      return delay(RTT_MS).then(() => new Promise((resolve) => {
        execFile('/bin/sh', ['-c', command], { cwd: tmp, timeout: (options?.timeout || 30) * 1000 }, (error, stdout, stderr) => {
          resolve({ output: String(stdout || '') + String(stderr || ''), exitCode: error ? 1 : 0, truncated: false });
        });
      }));
    },
    fs: new Proxy({}, { get: () => () => { fsCalls += 1; return delay(RTT_MS).then(() => ({})); } })
  };

  const t0 = Date.now();
  const snapshot = await fetchGradleSnapshot(bridge, tmp);
  const elapsed = Date.now() - t0;
  const textCount = Array.from(snapshot.files.keys()).length;
  assert.equal(fsCalls, 0, '批量快照扫描不应调用任何 fs.* RPC');
  assert.ok(bashCalls <= 4, `expected <=4 bash calls, got ${bashCalls}`);
  assert.ok(textCount >= 15, `expected settings/root/12 module/props files, got ${textCount}`);
  // 40ms RTT 下总耗时应在几百毫秒级（旧串行 fs 遍历上百次需要 4～15 秒）
  assert.ok(elapsed < 900, `remote simulated scan took too long: ${elapsed} ms (bash calls ${bashCalls})`);
  console.log(`remote-sim stats: bashCalls=${bashCalls}, fsCalls=${fsCalls}, elapsed=${elapsed}ms`);
});

test('首屏挂载不等待任何慢桥接调用：onMounted 后立即完成 DOM 渲染，后台数据稍后填充', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kk-first-paint-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  fs.writeFileSync(path.join(tmp, 'settings.gradle.kts'), 'rootProject.name = "SlowRemote"\n');
  fs.writeFileSync(path.join(tmp, 'build.gradle.kts'), 'plugins { kotlin("jvm") version "2.1.0" }\n');

  const SLOW_MS = 200;
  const bridge = {
    context: async () => {
      await delay(SLOW_MS);
      return {
        pluginId: 'jieapi.kotlin-kit', pageId: 'p', version: '2.0.0', languageTag: 'zh-CN', theme: 'light',
        workspaceName: 'slow-remote', contextKey: 'ctx-slow', visible: true, workspace: tmp, home: '/root', dataDir: tmp
      };
    },
    bash(command, options) {
      return delay(SLOW_MS).then(() => new Promise((resolve) => {
        execFile('/bin/sh', ['-c', command], { cwd: tmp, timeout: 30 }, (error, stdout, stderr) => {
          resolve({ output: String(stdout || '') + String(stderr || ''), exitCode: error ? 1 : 0, truncated: false });
        });
      }));
    },
    fs: {
      read: async () => { await delay(SLOW_MS); throw new Error('no state'); },
      write: async () => { await delay(SLOW_MS); },
      stat: async () => { await delay(SLOW_MS); return { exists: false, isDir: false, size: 0 }; },
      list: async () => { await delay(SLOW_MS); return { entries: [] }; },
      mkdir: async () => { await delay(SLOW_MS); },
      delete: async () => { await delay(SLOW_MS); },
      writeBinary: async () => { await delay(SLOW_MS); },
      watch: async () => () => {}
    },
    terminal: { run: async () => ({ tabId: 'x', state: 'running' }), poll: async () => ({ output: '', offset: 0, state: 'finished', exitCode: 0, truncated: false }), stop: async () => ({ ok: true }), write: async () => ({ ok: true }), list: async () => { await delay(SLOW_MS); return []; } },
    toast: async () => ({ ok: true }),
    ui: { close: async () => ({ ok: true }), setOverlay: async () => ({ ok: true }), onBack: async () => () => {} },
    clipboard: { write: async () => ({ ok: true }), read: async () => ({ text: '' }) },
    chat: { setDraft: async () => ({ accepted: true }) },
    events: { on: () => () => {} },
    log: { write: async () => ({ ok: true }) }
  };

  let store;
  const nodeOps = {
    createElement: (tag) => ({ tag, children: [], text: '', parent: null }),
    createText: (text) => ({ tag: '#text', text, parent: null }),
    createComment: (text) => ({ tag: '#comment', text, parent: null }),
    setElementText: (el, text) => { el.text = text; },
    insert: (child, parent) => { child.parent = parent; parent.children.push(child); },
    remove: () => {},
    patchProp: () => {},
    parentNode: (node) => node.parent,
    nextSibling: () => null,
    querySelector: () => null
  };
  const renderer = createRenderer(nodeOps);
  const Root = {
    setup() {
      store = createWorkbench(bridge);
      return () => h('div', { id: 'root' }, [
        h('span', { class: 'brand' }, store.workspaceName),
        h('span', { class: 'tab' }, store.tabs.map((t) => t.label).join('|'))
      ]);
    }
  };

  const app = renderer.createApp(Root);
  const container = { tag: '#container', children: [], text: '', parent: null };
  const t0 = Date.now();
  app.mount(container);
  const mountMs = Date.now() - t0;

  assert.ok(mountMs < 50, `mount must be synchronous and immediate, took ${mountMs} ms`);
  await nextTick();
  assert.ok(store, 'workbench store should be created synchronously during setup');
  assert.equal(store.projects.initialLoading, true);
  assert.ok(store.tabs.some((tab) => tab.value === 'build'));
  // 此时桥接 context() 的 200ms 延迟都还没结束，但组件树已经渲染完成
  assert.ok(Date.now() - t0 < SLOW_MS, 'first render completed before context() bridge resolved');

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { stop(); reject(new Error('background scan timed out')); }, 5000);
    const stop = watch(() => store.projects.initialLoading, (loading) => {
      if (!loading) { clearTimeout(timer); stop(); resolve(true); }
    });
  });
  assert.equal(store.projects.selectedRoot, tmp);
  assert.equal(store.config.isAndroidModule, false);
  app.unmount();
});
