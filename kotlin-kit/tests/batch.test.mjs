import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { loadTsModule } from './helpers.mjs';

const batch = await loadTsModule('src/pages/workbench/services/batchFs.ts');
const scanner = await loadTsModule('src/pages/workbench/services/projectScanner.ts');
const { queryTestReport } = await loadTsModule('src/pages/workbench/services/outputQueries.ts');

function runSh(script) {
  return execFileSync('/bin/sh', ['-c', script], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

test('批量索引与 NUL 分帧读取在真实 shell 上准确工作，且调用次数有硬上界', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kk-batch-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const files = {
    [`${tmp}/proj A/settings.gradle.kts`]: 'rootProject.name = "中文项目"\ninclude(":app")\n',
    [`${tmp}/proj A/build.gradle.kts`]: 'plugins { kotlin("jvm") version "2.1.0" }\n// 中文注释 { }\n',
    [`${tmp}/proj A/local.properties`]: 'sdk.dir=/opt/android-sdk\n',
    [`${tmp}/proj A/gradlew`]: '#!/bin/sh\nexit 0\n',
    [`${tmp}/proj A/app/build.gradle.kts`]: 'plugins { id("com.android.application") }\nandroid { namespace = "com.a" }\n',
    [`${tmp}/proj A/app/src/main/AndroidManifest.xml`]: '<manifest />\n',
    [`${tmp}/proj A/build/generated/skip/build.gradle`]: 'should be pruned',
    [`${tmp}/proj A/node_modules/pkg/build.gradle`]: 'should be pruned',
    [`${tmp}/proj A/.git/settings.gradle`]: 'should be pruned'
  };
  for (const [filePath, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  }
  // 一个含单引号的特殊路径
  const trickyPath = `${tmp}/proj A/app/src/it/test-file's name.txt`;
  fs.mkdirSync(path.dirname(trickyPath), { recursive: true });
  fs.writeFileSync(trickyPath, 'x');
  // 超大文件验证 dd 截断安全
  const bigPath = `${tmp}/proj A/big/build.gradle.kts`;
  fs.mkdirSync(path.dirname(bigPath), { recursive: true });
  fs.writeFileSync(bigPath, 'a'.repeat(90 * 1024));

  const indexScript = batch.buildIndexScript(tmp, 6);
  assert.ok(indexScript.length <= 3400);
  const indexOut = runSh(indexScript);
  const parsed = batch.parseIndexOutput(indexOut);
  const paths = parsed.items.map((i) => i.path);
  assert.ok(paths.some((p) => p.endsWith('proj A/settings.gradle.kts')));
  assert.ok(!paths.some((p) => p.includes('/build/') || p.includes('node_modules') || p.includes('.git')), paths.join('\n'));
  assert.ok(parsed.rootTopNames.includes('proj A'));

  const textItems = parsed.items.filter((i) => batch.isConfigTextPath(i.path));
  const batches = batch.planReadBatches(textItems);
  for (const b of batches) {
    const script = batch.buildReadScript(b);
    assert.ok(script.length <= 3400, `script too long: ${script.length}`);
    assert.ok(script.includes('dd if='));
  }

  // 真实 shell 执行第一批（同时模拟 SSH 登录 banner 前缀）
  const firstBatchOut = runSh(batch.buildReadScript(batches[0]));
  const parsedFiles = batch.parseFramedFiles('MOTD welcome banner\n' + firstBatchOut);
  assert.equal(parsedFiles.get(`${tmp}/proj A/settings.gradle.kts`), files[`${tmp}/proj A/settings.gradle.kts`]);
  assert.equal(parsedFiles.get(`${tmp}/proj A/local.properties`), files[`${tmp}/proj A/local.properties`]);

  const bigOut = runSh(batch.buildReadScript([{ path: bigPath, size: 90 * 1024 }]));
  const bigParsed = batch.parseFramedFiles(bigOut);
  assert.equal(bigParsed.get(bigPath).length, 60 * 1024);
});

test('纯内存快照构建项目与模块（包括自定义 projectDir 映射）零 fs 调用', () => {
  const root = '/ws';
  const textFiles = {
    [`${root}/settings.gradle.kts`]: 'rootProject.name = "RootAgg"\ninclude(":app", ":feat")\nproject(":feat").projectDir = file("modules/feat")\n',
    [`${root}/build.gradle.kts`]: 'plugins { id("com.android.application") version "8.9.3" apply false }\n',
    [`${root}/gradlew`]: '',
    [`${root}/gradle/wrapper/gradle-wrapper.properties`]: 'distributionUrl=https\\://x/gradle-8.11.1-bin.zip\n',
    [`${root}/app/build.gradle.kts`]: 'plugins { id("com.android.application") }\nandroid { namespace = "com.x" buildTypes { create("beta") { initWith(getByName("release")) } } }\n',
    [`${root}/modules/feat/build.gradle.kts`]: 'plugins { kotlin("jvm") }\n'
  };
  const paths = new Set([
    ...Object.keys(textFiles),
    `${root}/app/src/main/AndroidManifest.xml`,
    `${root}/gradle/wrapper/gradle-wrapper.jar`
  ]);
  const snapshot = {
    workspaceRoot: root,
    rootTopNames: ['.git', 'settings.gradle.kts', 'app'],
    paths,
    sizes: new Map(),
    files: new Map(Object.entries(textFiles))
  };
  const { projects, rootAvailable } = scanner.projectsFromSnapshot(snapshot);
  assert.equal(rootAvailable, false);
  assert.equal(projects.length, 1);
  assert.equal(projects[0].name, 'RootAgg');
  assert.equal(projects[0].gradleVersion, '8.11.1');
  assert.equal(projects[0].hasWrapperJar, true);
  assert.deepEqual(projects[0].modules.map((m) => m.path), [':app', ':feat']);
  assert.equal(projects[0].modules[0].kind, 'android-app');
  assert.deepEqual(projects[0].modules[0].buildTypes.map((b) => b.name), ['debug', 'release', 'beta']);
  assert.equal(projects[0].modules[1].dir, `${root}/modules/feat`);
});

test('测试 XML 汇总常规集只需 1 次 bash、0 次 fs，超预算时自动回退批量读取', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kk-xml-budget-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const dir = path.join(tmp, 'build/test-results/testBetaUnitTest');
  fs.mkdirSync(dir, { recursive: true });
  const xml = (name, ok) => `<testsuite name="${name}" tests="2" failures="${ok ? 0 : 1}" errors="0" skipped="0"><testcase name="a" classname="${name}"/><testcase name="b" classname="${name}">${ok ? '' : '<failure message="boom">at X.kt:1</failure>'}</testcase></testsuite>`;
  fs.writeFileSync(path.join(dir, 'TEST-1.xml'), xml('T1', true));
  fs.writeFileSync(path.join(dir, 'TEST-2.xml'), xml('T2', false));
  fs.writeFileSync(path.join(dir, 'stale-other.xml'), '<not-xml');

  let bashCalls = 0;
  let fsCalls = 0;
  const bridge = {
    bash(command, options) {
      bashCalls += 1;
      return new Promise((resolve) => {
        execFile('/bin/sh', ['-c', command], { timeout: (options?.timeout || 30) * 1000 }, (error, stdout, stderr) => {
          resolve({ output: String(stdout || '') + String(stderr || ''), exitCode: error ? 1 : 0, truncated: false });
        });
      });
    },
    fs: { read: async () => { fsCalls += 1; throw new Error('should not use fs.read'); } }
  };
  const moduleDir = tmp;
  const report = await queryTestReport(bridge, moduleDir, ['testBetaUnitTest']);
  assert.equal(bashCalls, 1, `expected 1 bash call, got ${bashCalls}`);
  assert.equal(fsCalls, 0);
  assert.equal(report.total, 4);
  assert.equal(report.failures, 1);
  assert.equal(report.passed, 3);

  // 塞入 70KB 超大 XML 触发预算跳过 -> 自动走批量回退并仍能出报告
  fs.writeFileSync(path.join(dir, 'TEST-big.xml'), '<testsuite tests="0" failures="0" errors="0" skipped="0">' + ' '.repeat(70 * 1024) + '</testsuite>');
  const report2 = await queryTestReport(bridge, moduleDir, ['testBetaUnitTest']);
  assert.ok(report2 && report2.total === 4, JSON.stringify(report2));
});

test('批量正文分批同时受 3400 字符命令与输出字节预算约束', () => {
  const many = Array.from({ length: 120 }, (_, i) => ({
    path: `/workspace/${'d'.repeat(28)}/module-${i}/src-${i}/build.gradle.kts`,
    size: 18 * 1024
  }));
  const batches = batch.planReadBatches(many);
  assert.ok(batches.length >= 3);
  for (const b of batches) {
    const script = batch.buildReadScript(b);
    assert.ok(script.length <= 3400);
    const est = b.reduce((sum, item) => sum + Math.min(item.size, 60 * 1024), 0);
    assert.ok(est <= 62 * 1024);
  }
});
