import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadTsModule } from './helpers.mjs';

const dsl = await loadTsModule('src/pages/workbench/domain/gradleDsl.ts');
const properties = await loadTsModule('src/pages/workbench/domain/properties.ts');
const model = await loadTsModule('src/pages/workbench/domain/modules.ts');
const planner = await loadTsModule('src/pages/workbench/domain/planner.ts');
const parsers = {
  ...(await loadTsModule('src/pages/workbench/domain/output.ts')),
  ...(await loadTsModule('src/pages/workbench/domain/junit.ts'))
};
const templates = await loadTsModule('src/pages/workbench/domain/templates.ts');
const scanner = await loadTsModule('src/pages/workbench/services/projectScanner.ts');

const AICODE_LIKE_BUILD = `
import java.util.Properties

// buildTypes { create("fake") { } }
plugins {
    id("com.android.application")
    kotlin("android") version "2.2.21"
}

val regex = Regex("""^(\\d+\\.\\d+\\.(?:dev|beta))$""")
val interpolated = "value is \${mapOf("a" to "{nested}")}"

android {
    namespace = "com.aicode"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.aicode"
        minSdk = 26
        targetSdk = 28
        versionCode = gitCommitCount()
        versionName = "1.7.0-dev"
    }

    flavorDimensions += "container"
    productFlavors {
        create("universal") {
            dimension = "container"
            ndk { abiFilters += listOf("arm64-v8a", "x86_64") }
        }
        create("armsolo") {
            dimension = "container"
            ndk { abiFilters += "arm64-v8a" }
        }
        create("x86solo") { dimension = "container" }
    }

    buildTypes {
        // create("commented") { }
        debug {
            applicationIdSuffix = ".debug"
        }
        release {
            isMinifyEnabled = true
            vcsInfo { include = false }
        }
        // beta 继承 release；注释里 create("bad") 不应被识别
        create("beta") {
            initWith(getByName("release"))
            applicationIdSuffix = ".beta"
            matchingFallbacks += "release"
        }
    }
}
`;

test('Gradle DSL 解析忽略注释与字符串插值，识别 AiCode 的 beta buildType 和 flavor', () => {
  const buildTypes = dsl.parseExplicitBuildTypes(AICODE_LIKE_BUILD);
  assert.deepEqual(buildTypes.map((item) => item.name), ['debug', 'release', 'beta']);
  const beta = buildTypes.find((item) => item.name === 'beta');
  assert.equal(beta.baseType, 'release');
  assert.equal(beta.applicationIdSuffix, '.beta');
  assert.equal(buildTypes.find((item) => item.name === 'release').minifyEnabled, true);

  const { flavors, dimensions } = dsl.parseFlavorConfig(AICODE_LIKE_BUILD);
  assert.deepEqual(dimensions, ['container']);
  assert.deepEqual(flavors.map((item) => item.name), ['universal', 'armsolo', 'x86solo']);

  const module = model.buildModuleInfo({
    path: ':app',
    dir: '/ws/AiCode/app',
    buildFile: '/ws/AiCode/app/build.gradle.kts',
    buildSource: AICODE_LIKE_BUILD,
    rootBuildSource: '',
    hasManifest: true
  });
  assert.equal(module.kind, 'android-app');
  assert.equal(module.config.applicationId, 'com.aicode');
  assert.equal(module.config.compileSdk, '36');
  assert.equal(module.config.targetSdk, '28');
  assert.equal(module.config.versionCode, 'gitCommitCount()');

  const variants = model.computeVariants(module.buildTypes, module.flavors, module.flavorDimensions);
  assert.equal(variants.length, 9);
  assert.ok(variants.some((item) => item.name === 'universalBeta' && item.buildType === 'beta'));
  assert.ok(variants.some((item) => item.name === 'armsoloRelease'));
  assert.ok(variants.some((item) => item.name === 'x86soloDebug'));

  const betaAppId = model.effectiveApplicationId(module.config, module.buildTypes, module.flavors, 'beta', ['universal']);
  assert.equal(betaAppId, 'com.aicode.beta');
  const debugAppId = model.effectiveApplicationId(module.config, module.buildTypes, module.flavors, 'debug', ['armsolo']);
  assert.equal(debugAppId, 'com.aicode.debug');
});

test('新增 buildType 在 Kotlin DSL 与 Groovy 中均可插入并重新解析', () => {
  const spec = {
    name: 'nightly',
    baseType: 'release',
    applicationIdSuffix: '.nightly',
    versionNameSuffix: '-nightly',
    matchingFallbacks: ['release'],
    minify: true,
    debuggable: false
  };
  const added = dsl.addAndroidBuildType(AICODE_LIKE_BUILD, spec, true);
  assert.equal(added.ok, true, added.error);
  const types = dsl.parseExplicitBuildTypes(added.content);
  assert.deepEqual(types.map((item) => item.name), ['debug', 'release', 'beta', 'nightly']);
  const nightly = types.find((item) => item.name === 'nightly');
  assert.equal(nightly.baseType, 'release');
  assert.equal(nightly.applicationIdSuffix, '.nightly');
  assert.equal(nightly.minifyEnabled, true);
  const flavors = dsl.parseFlavorConfig(added.content);
  assert.equal(flavors.flavors.length, 3);
  const view = dsl.createGradleSourceView(added.content);
  let braceDepth = 0;
  for (const ch of view.mask) {
    if (ch === '{') braceDepth += 1;
    else if (ch === '}') {
      braceDepth -= 1;
      assert.ok(braceDepth >= 0);
    }
  }
  assert.equal(braceDepth, 0);

  const groovy = `
plugins { id 'com.android.application' version '8.9.3' }
android {
    namespace 'com.demo'
    buildTypes {
        release {
            minifyEnabled false
        }
    }
}
`;
  const gAdded = dsl.addAndroidBuildType(groovy, { ...spec, minify: false }, false);
  assert.equal(gAdded.ok, true, gAdded.error);
  assert.match(gAdded.snippet, /initWith buildTypes\.getByName\('release'\)/);
  assert.match(gAdded.snippet, /minifyEnabled false/);
  const gTypes = dsl.parseExplicitBuildTypes(gAdded.content);
  assert.deepEqual(gTypes.map((item) => item.name), ['release', 'nightly']);

  const noBuildTypes = 'android {\n    namespace = "com.x"\n}\n';
  const created = dsl.addAndroidBuildType(noBuildTypes, spec, true);
  assert.equal(created.ok, true);
  assert.deepEqual(dsl.parseExplicitBuildTypes(created.content).map((item) => item.name), ['nightly']);

  assert.equal(dsl.addAndroidBuildType(AICODE_LIKE_BUILD, { ...spec, name: 'beta' }, true).ok, false);
  assert.equal(dsl.addAndroidBuildType(AICODE_LIKE_BUILD, { ...spec, name: 'class' }, true).ok, false);
  assert.equal(dsl.addAndroidBuildType(AICODE_LIKE_BUILD, { ...spec, applicationIdSuffix: 'bad suffix' }, true).ok, false);
});

test('settings 解析 include 与 projectDir 映射，并识别聚合根', () => {
  const settings = `
rootProject.name = "Demo"
include(":app", ":feature:home")
include ':legacy'
project(":feature:home").projectDir = file("features/home")
// include(":ignored")
`;
  const parsed = dsl.parseSettingsModules(settings);
  assert.deepEqual(parsed.modules.map((item) => item.path), [':app', ':feature:home', ':legacy']);
  assert.equal(parsed.modules.find((item) => item.path === ':feature:home').relativeDir, 'features/home');
  assert.equal(parsed.modules.find((item) => item.path === ':legacy').relativeDir, 'legacy');

  assert.equal(dsl.isAggregatorPluginsFile(`
plugins {
    id("com.android.application") version "8.9.3" apply false
    kotlin("android") version "2.1.0" apply false
}
`), true);
  assert.equal(dsl.isAggregatorPluginsFile(`
plugins {
    id("com.android.application")
        version "8.9.3"
        apply false
}
`), true);
  assert.equal(dsl.isAggregatorPluginsFile(templates.blankProjectFiles('demo', { template: 'android' })['build.gradle.kts']), true);
  assert.equal(dsl.isAggregatorPluginsFile(templates.blankProjectFiles('demo', { template: 'app' })['build.gradle.kts']), false);
});

function projectsFromPlainFiles(files, root = '/ws') {
  const rootNames = new Set();
  for (const p of Object.keys(files)) {
    const rel = p.startsWith(root + '/') ? p.slice(root.length + 1) : p;
    const seg = rel.split('/')[0];
    if (seg) rootNames.add(seg);
  }
  return scanner.projectsFromSnapshot({
    workspaceRoot: root,
    rootTopNames: Array.from(rootNames),
    paths: new Set(Object.keys(files)),
    sizes: new Map(Object.entries(files).map(([p, c]) => [p, c.length])),
    files: new Map(Object.entries(files))
  }).projects;
}

test('项目扫描区分独立根与子模块，解析自定义 projectDir 和 JVM 项目', () => {
  const files = {
    '/ws/AiCode/settings.gradle.kts': 'rootProject.name = "AiCode"\ninclude(":app", ":feature:ui")\nproject(":feature:ui").projectDir = file("modules/ui")\n',
    '/ws/AiCode/build.gradle.kts': templates.blankProjectFiles('AiCode', { template: 'android' })['build.gradle.kts'],
    '/ws/AiCode/gradlew': '#!/bin/sh\n',
    '/ws/AiCode/app/build.gradle.kts': AICODE_LIKE_BUILD,
    '/ws/AiCode/modules/ui/build.gradle.kts': 'plugins { kotlin("android") }\nandroid { namespace = "com.ui" }\n',
    '/ws/kotlin-app/settings.gradle.kts': 'rootProject.name = "kotlin-app"\n',
    '/ws/kotlin-app/build.gradle.kts': templates.blankProjectFiles('kotlin-app', { template: 'app' })['build.gradle.kts']
  };
  const projects = projectsFromPlainFiles(files, '/ws');
  assert.equal(projects.length, 2);
  const ai = projects.find((project) => project.name === 'AiCode');
  assert.ok(ai);
  assert.equal(ai.hasWrapper, true);
  assert.deepEqual(ai.modules.map((item) => item.path), [':app', ':feature:ui']);
  assert.equal(ai.modules[0].kind, 'android-app');
  assert.equal(ai.modules[0].dir, '/ws/AiCode/app');
  assert.equal(ai.modules[1].dir, '/ws/AiCode/modules/ui');

  const kt = projects.find((project) => project.name === 'kotlin-app');
  assert.equal(kt.modules.length, 1);
  assert.equal(kt.modules[0].path, ':');
  assert.equal(kt.modules[0].kind, 'kotlin-jvm');
});

test('执行计划支持 buildType × flavor、自定义任务与防 shell 注入参数', () => {
  const env = {
    javaPresent: true,
    javaVersionLine: 'openjdk version "21"',
    javaMajor: 21,
    javaHome: '/usr/lib/jvm/java-21',
    sdkDir: '/root/android/sdk',
    platforms: ['36'],
    buildTools: ['35.0.0'],
    adbPath: '/root/android/sdk/platform-tools/adb',
    systemGradle: '',
    cachedGradle: '',
    arch: 'aarch64',
    isArm64: true,
    hasAapt2Override: true,
    localSdkDir: '',
    hasLocalProperties: false
  };
  const options = { ...planner.DEFAULT_RUN_OPTIONS };
  const plan = planner.buildExecutionPlan({
    kind: 'android-app',
    modulePath: ':app',
    moduleDir: '/ws/AiCode/app',
    variantName: 'universalBeta',
    buildTypeName: 'beta',
    action: 'build',
    customTasks: '',
    extraArgs: '-Pkotlin.compiler.execution.strategy=in-process',
    options,
    applicationId: 'com.aicode.beta'
  });
  assert.equal(plan.valid, true, plan.error);
  assert.deepEqual(plan.tasks, [':app:assembleUniversalBeta']);
  assert.equal(plan.label, '打包 APK');

  const runner = { kind: 'wrapper', command: 'sh ./gradlew', display: './gradlew' };
  const shell = planner.buildGradleShellCommand({
    rootPath: '/ws/AiCode',
    runner,
    plan,
    env,
    deviceSerial: '127.0.0.1:45555'
  });
  assert.match(shell, /export ANDROID_HOME='\/root\/android\/sdk'/);
  assert.match(shell, /adb' connect '127.0.0.1:45555'/);
  assert.match(shell, /export ANDROID_SERIAL='127.0.0.1:45555'/);
  assert.match(shell, /:app:assembleUniversalBeta/);

  const hostile = planner.buildExecutionPlan({
    kind: 'kotlin-jvm',
    modulePath: ':',
    moduleDir: '/ws/kotlin-app',
    variantName: '',
    buildTypeName: '',
    action: 'test',
    customTasks: '',
    extraArgs: "--offline -Pmsg='hello world' -Pevil=$(touch /tmp/pwned);id",
    options: { ...options, cleanFirst: true, testFilter: '*MainTest*' },
    applicationId: ''
  });
  assert.equal(hostile.valid, true, hostile.error);
  assert.deepEqual(hostile.tasks, ['clean', 'test']);
  assert.deepEqual(hostile.expectedTestDirs, ['test']);
  const hostileShell = planner.buildGradleShellCommand({ rootPath: '/ws/kotlin-app', runner, plan: hostile, env });
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kotlin-kit-inject-'));
  try {
    const markers = ['m1', 'm2', 'm3'].map((name) => path.join(tempDir, name));
    const payload = `-Pcmd=$(touch ${markers[0]}) -Psemi=x;touch ${markers[1]} "x'; touch ${markers[2]}; #"`;
    const execPlan = planner.buildExecutionPlan({
      kind: 'kotlin-jvm', modulePath: ':', moduleDir: tempDir, variantName: '', buildTypeName: '',
      action: 'custom', customTasks: 'help', extraArgs: payload, options, applicationId: ''
    });
    assert.equal(execPlan.valid, true, execPlan.error);
    const execShell = planner.buildGradleShellCommand({
      rootPath: tempDir,
      runner: { kind: 'system', command: '/bin/true', display: 'true', binaryPath: '/bin/true' },
      plan: execPlan,
      env
    });
    execFileSync('/bin/sh', ['-c', execShell], { stdio: 'pipe', timeout: 10000 });
    for (const marker of markers) assert.equal(fs.existsSync(marker), false, 'shell injection executed: ' + marker);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  assert.ok(planner.buildGradleDisplayCommand(plan, runner).startsWith('./gradlew :app:assembleUniversalBeta'));

  const custom = planner.buildExecutionPlan({
    kind: 'android-app',
    modulePath: ':app',
    moduleDir: '/ws/AiCode/app',
    variantName: 'universalBeta',
    buildTypeName: 'beta',
    action: 'custom',
    customTasks: 'checkMigrations :app:assembleUniversalBeta :app:testUniversalBetaUnitTest',
    extraArgs: '',
    options,
    applicationId: 'com.aicode.beta'
  });
  assert.deepEqual(custom.tasks, ['checkMigrations', ':app:assembleUniversalBeta', ':app:testUniversalBetaUnitTest']);
  assert.deepEqual(custom.expectedTestDirs, ['testUniversalBetaUnitTest']);

  const unclosed = planner.buildExecutionPlan({
    kind: 'kotlin-jvm', modulePath: ':', moduleDir: '/ws', variantName: '', buildTypeName: '',
    action: 'build', customTasks: '', extraArgs: '"unclosed', options, applicationId: ''
  });
  assert.equal(unclosed.valid, false);
});

test('Android 与 JVM 模板完整可用，包名校验拦截 Kotlin 关键字', () => {
  const androidFiles = templates.blankProjectFiles('my-app', {
    template: 'android',
    packageName: 'com.example.demo',
    sdkDir: '/root/android/sdk',
    compileSdk: '36',
    minSdk: 24
  });
  assert.ok(androidFiles['app/src/main/kotlin/com/example/demo/MainActivity.kt']);
  assert.ok(androidFiles['app/src/main/AndroidManifest.xml']);
  assert.match(androidFiles['local.properties'], /sdk\.dir=\/root\/android\/sdk/);
  assert.match(androidFiles['gradle/wrapper/gradle-wrapper.properties'], /gradle-8\.11\.1-bin\.zip/);
  const module = model.buildModuleInfo({
    path: ':app',
    dir: '/ws/my-app/app',
    buildFile: '/ws/my-app/app/build.gradle.kts',
    buildSource: androidFiles['app/build.gradle.kts'],
    rootBuildSource: androidFiles['build.gradle.kts'],
    hasManifest: true
  });
  assert.equal(module.kind, 'android-app');
  assert.deepEqual(module.buildTypes.map((item) => item.name), ['debug', 'release']);
  assert.doesNotMatch(androidFiles['app/build.gradle.kts'], /create\("beta"\)/);
  assert.equal(model.effectiveApplicationId(module.config, module.buildTypes, module.flavors, 'release', []), 'com.example.demo');

  assert.equal(templates.isValidPackageName('com.example.app_2'), true);
  assert.equal(templates.isValidPackageName('com.class.app'), false);
  assert.equal(templates.isValidPackageName('com._'), false);
});

test('诊断解析兼容 Kotlin / Javac / Lint 和 ANSI，XML 测试报告由解析器正确处理', () => {
  const log = [
    '\u001b[31me: file:///ws/app/src/main/java/com/demo/Foo.kt:12:5\u001b[0m Unresolved reference: bar',
    'w: /ws/app/src/main/java/com/demo/Foo.kt:18:1 Unused variable',
    '/ws/app/src/main/java/com/demo/Bar.java:9: error: cannot find symbol',
    '/ws/app/src/main/java/com/demo/Foo.kt:3:4: Warning: Unused parameter [UnusedParameter]',
    'e: file:///ws/app/src/main/java/com/demo/Foo.kt:12:5 Unresolved reference: bar'
  ].join('\n');
  const diagnostics = parsers.parseDiagnostics(log, '/ws');
  assert.equal(diagnostics.length, 4);
  assert.equal(diagnostics[0].severity, 'error');
  assert.equal(diagnostics[0].location, 'app/src/main/java/com/demo/Foo.kt:12:5');
  assert.equal(diagnostics[1].severity, 'warning');

  const xml1 = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="com.demo.FooTest" tests="3" failures="1" errors="0" skipped="1">
  <testcase name="passes" classname="com.demo.FooTest" time="0.01"/>
  <testcase name="fails &lt;here&gt;" classname="com.demo.FooTest">
    <failure message="expected: &lt;a&gt; but was: &quot;b&quot;"><![CDATA[java.lang.AssertionError: expected: <a>
  at com.demo.FooTest.fails(FooTest.kt:42)
]]></failure>
  </testcase>
  <testcase name="skip" classname="com.demo.FooTest"><skipped/></testcase>
</testsuite>`;
  const xml2 = `<testsuite name="Other" tests="2" failures='1' errors='0' skipped='0'>
  <testcase name="bad" classname="Other"><error message='boom &amp; crash'>stack</error></testcase>
  <testcase name="ok" classname="Other"/>
</testsuite>`;
  const report = parsers.parseJUnitReports([
    { path: '/ws/app/build/test-results/testDebugUnitTest/TEST-1.xml', content: xml1 },
    { path: '/ws/app/build/test-results/testDebugUnitTest/TEST-2.xml', content: xml2 }
  ]);
  assert.equal(report.suites, 2);
  assert.equal(report.total, 5);
  assert.equal(report.failures, 2);
  assert.equal(report.skipped, 1);
  assert.equal(report.passed, 2);
  assert.equal(report.failed.length, 2);
  assert.equal(report.failed[0].name, 'com.demo.FooTest.fails <here>');
  assert.equal(report.failed[0].location, 'FooTest.kt:42');
  assert.equal(report.failed[1].message, 'boom & crash');

  const xmlPaths = [
    '/ws/app/build/test-results/testDebugUnitTest/TEST-a.xml',
    '/ws/app/build/test-results/testReleaseUnitTest/TEST-b.xml'
  ];
  assert.deepEqual(parsers.selectTestXmlPaths(xmlPaths, '/ws/app', ['testReleaseUnitTest']), [xmlPaths[1]]);

  const artifacts = parsers.parseFindArtifacts([
    '1700000000.000|100|/ws/app/build/outputs/apk/debug/old.apk',
    '1800000000.500|2048|/ws/app/build/outputs/apk/universal/beta/app-universal-beta.apk'
  ].join('\n'));
  assert.equal(artifacts.length, 2);
  assert.equal(artifacts[0].kindLabel, 'APK');
  assert.equal(artifacts[0].size, 2048);
  assert.equal(planner.artifactMatchesVariant(artifacts[0], 'universalBeta', '/ws/app'), true);

  const devices = parsers.parseAdbDevices('List of devices attached\nemulator-5554\tdevice product:sdk model:Pixel_8 device:shiba\n127.0.0.1:5555\toffline\n* daemon started\n');
  assert.equal(devices.length, 2);
  assert.equal(devices[0].model, 'Pixel_8');
  assert.equal(devices[1].state, 'offline');
});

test('local.properties 读写转义安全', () => {
  const initial = '# comment\nfoo=bar\nsdk.dir=/old/sdk\n';
  const updated = properties.upsertProperty(initial, 'sdk.dir', 'C:\\Android Sdk');
  assert.equal(properties.readProperty(updated, 'sdk.dir'), 'C:/Android Sdk');
  assert.match(updated, /foo=bar/);
});
