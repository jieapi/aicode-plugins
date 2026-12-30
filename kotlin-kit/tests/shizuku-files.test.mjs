import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './helpers.mjs';

const shizuku = await loadTsModule('src/pages/workbench/services/shizuku.ts');
const systemFile = await loadTsModule('src/pages/workbench/services/systemFile.ts');
const shizukuInstall = await loadTsModule('src/pages/workbench/services/shizukuInstall.ts');
const stateStore = await loadTsModule('src/pages/workbench/services/stateStore.ts');
const planner = await loadTsModule('src/pages/workbench/domain/planner.ts');
const { useSystemActions } = await loadTsModule('src/pages/workbench/composables/useSystemActions.ts');
const { useShizukuDevice } = await loadTsModule('src/pages/workbench/composables/useShizukuDevice.ts');

const BASE_OPTIONS = { ...planner.DEFAULT_RUN_OPTIONS };

function fakeFeedback(confirmResult = true) {
  const toasts = [];
  let confirmCalls = 0;
  return {
    toasts,
    get confirmCalls() { return confirmCalls; },
    toast: (m) => { toasts.push(m); },
    askConfirm: async () => { confirmCalls += 1; return confirmResult; }
  };
}

test('Shizuku 命令构造严格校验包名并解析设备/安装信息输出', () => {
  const cmd = shizuku.buildShizukuInfoCommand('com.example.beta');
  assert.ok(cmd.includes('pm path "$P"') && cmd.includes('dumpsys package "$P"'));

  const parsed = shizuku.parseShizukuInfo([
    '__UID__2000', '__MODEL__Pixel Test', '__ANDROID__14', '__SDK__34', '__INSTALLED__1',
    'versionName=1.2.3-beta', 'versionCode=42 minSdk=26 targetSdk=34'
  ].join('\n'));
  assert.equal(parsed.uid, 2000);
  assert.equal(parsed.installed, true);
  assert.equal(parsed.versionName, '1.2.3-beta');
  assert.equal(parsed.versionCode, '42');

  assert.throws(() => shizuku.buildShizukuLaunchCommand('com.x; id'));
  assert.throws(() => shizuku.buildShizukuUninstallCommand('$(touch /tmp/x)'));
  assert.throws(() => shizuku.buildShizukuForceStopCommand(''));

  assert.match(shizuku.describeShizukuFailure({ code: 'SHIZUKU_NOT_AUTHORIZED' }), /详情页开启 Shizuku 权限/);
  assert.match(shizuku.describeShizukuFailure({ code: 'SHIZUKU_NOT_DECLARED' }), /未声明 Shizuku/);

  const logcatCmd = shizuku.buildShizukuLogcatCommand('com.example.app');
  assert.ok(logcatCmd.includes('pidof') && logcatCmd.includes('--pid='));
});

test('安装动作支持系统安装器、Shizuku 免安装器与 Gradle install 三种模式', () => {
  const sysPlan = planner.buildExecutionPlan({
    kind: 'android-app', modulePath: ':app', moduleDir: '/ws/app', variantName: 'beta', buildTypeName: 'beta',
    action: 'install', customTasks: '', extraArgs: '', options: { ...BASE_OPTIONS, installMethod: 'system' }, applicationId: 'com.x.beta'
  });
  assert.deepEqual(sysPlan.tasks, [':app:assembleBeta']);
  assert.equal(sysPlan.installAfterAssemble, true);
  assert.equal(sysPlan.launchAfterInstall, false);
  assert.equal(sysPlan.valid, true);

  const sysInstallRun = planner.buildExecutionPlan({
    kind: 'android-app', modulePath: ':app', moduleDir: '/ws/app', variantName: 'beta', buildTypeName: 'beta',
    action: 'install-run', customTasks: '', extraArgs: '', options: { ...BASE_OPTIONS, installMethod: 'system' }, applicationId: ''
  });
  assert.deepEqual(sysInstallRun.tasks, [':app:assembleBeta']);
  assert.equal(sysInstallRun.installAfterAssemble, true);

  const szPlan = planner.buildExecutionPlan({
    kind: 'android-app', modulePath: ':app', moduleDir: '/ws/app', variantName: 'beta', buildTypeName: 'beta',
    action: 'install-run', customTasks: '', extraArgs: '', options: { ...BASE_OPTIONS, installMethod: 'shizuku' }, applicationId: 'com.x.beta'
  });
  assert.deepEqual(szPlan.tasks, [':app:assembleBeta']);
  assert.equal(szPlan.installMethod, 'shizuku');
  assert.equal(szPlan.installAfterAssemble, true);
  assert.equal(szPlan.launchAfterInstall, false, 'Shizuku 启动在安装回调内完成，不走 launchAfterInstall');
  assert.match(szPlan.label, /Shizuku/);
  assert.equal(szPlan.valid, true);

  const gradlePlan = planner.buildExecutionPlan({
    kind: 'android-app', modulePath: ':app', moduleDir: '/ws/app', variantName: 'beta', buildTypeName: 'beta',
    action: 'install-run', customTasks: '', extraArgs: '', options: { ...BASE_OPTIONS, installMethod: 'gradle' }, applicationId: 'com.x.beta'
  });
  assert.deepEqual(gradlePlan.tasks, [':app:installBeta']);
  assert.equal(gradlePlan.launchAfterInstall, true);
  assert.equal(gradlePlan.installAfterAssemble, false);

  // 非 gradle 的两种模式均不在 assemble 命令上注入 ANDROID_SERIAL
  const env = { javaHome: '', sdkDir: '', adbPath: '/sdk/adb' };
  const szShell = planner.buildGradleShellCommand({
    rootPath: '/ws', runner: { kind: 'wrapper', command: './gradlew', display: './gradlew' },
    plan: szPlan, env, deviceSerial: szPlan.installAfterAssemble ? '' : '127.0.0.1:5555'
  });
  assert.ok(!szShell.includes('ANDROID_SERIAL'));
  const gradleShell = planner.buildGradleShellCommand({
    rootPath: '/ws', runner: { kind: 'wrapper', command: './gradlew', display: './gradlew' },
    plan: gradlePlan, env, deviceSerial: gradlePlan.installAfterAssemble ? '' : '127.0.0.1:5555'
  });
  assert.ok(gradleShell.includes('ANDROID_SERIAL'));

  // 变体产物路径匹配（beta 变体不被 debug 串扰）
  const betaApk = { name: 'app-beta-unsigned.apk', path: '/ws/app/build/outputs/apk/beta/app-beta-unsigned.apk', extension: 'apk' };
  const debugApk = { name: 'app-debug.apk', path: '/ws/app/build/outputs/apk/debug/app-debug.apk', extension: 'apk' };
  assert.equal(planner.artifactMatchesVariant(betaApk, 'beta', '/ws/app'), true);
  assert.equal(planner.artifactMatchesVariant(debugApk, 'beta', '/ws/app'), false);
  assert.equal(planner.artifactMatchesVariant(debugApk, 'debug', '/ws/app'), true);

  assert.equal(stateStore.normalizeOptions({ installMethod: 'shizuku' }).installMethod, 'shizuku');
  assert.equal(stateStore.normalizeOptions({ installMethod: 'gradle' }).installMethod, 'gradle');
  assert.equal(stateStore.normalizeOptions({ installMethod: 'bogus' }).installMethod, 'system');
});

test('openFile 系统安装处理权限跳转、未签名确认与旧宿主降级', async () => {
  const calls = { openFile: [] };
  let openBehavior = async (path, opts) => { calls.openFile.push([path, opts]); return { ok: true, install: true }; };
  const bridge = {
    ui: {
      openFile: (path, opts) => openBehavior(path, opts)
    }
  };
  const fb = fakeFeedback(true);
  const sys = useSystemActions(bridge, fb);

  await sys.installApk({ name: 'app-debug.apk', path: '/ws/app/build/outputs/apk/debug/app-debug.apk', extension: 'apk' });
  assert.equal(calls.openFile.length, 1);
  assert.equal(calls.openFile[0][0], '/ws/app/build/outputs/apk/debug/app-debug.apk');
  assert.equal(calls.openFile[0][1].mimeType, 'application/vnd.android.package-archive');
  assert.equal(calls.openFile[0][1].channel, 'follow');

  // unsigned APK 拒绝确认则不调用 openFile
  fb.askConfirm = async () => false;
  const beforeUnsigned = calls.openFile.length;
  const cancelRes = await sys.installApkForRun({ name: 'app-beta-unsigned.apk', path: '/ws/b.apk', extension: 'apk' });
  assert.equal(cancelRes.ok, false);
  assert.equal(calls.openFile.length, beforeUnsigned);

  // openFile 抛权限错误码时友好提示
  openBehavior = async () => { throw Object.assign(new Error('permission required'), { code: 'INSTALL_PERMISSION_REQUIRED' }); };
  const permRes = await systemFile.installApkWithSystem(bridge, '/ws/a.apk', 'a.apk');
  assert.equal(permRes.ok, false);
  assert.match(permRes.message, /安装未知应用/);

  // 旧宿主缺少方法时不崩溃
  const oldBridge = { ui: {} };
  assert.equal((await systemFile.installApkWithSystem(oldBridge, '/a.apk', 'a.apk')).ok, false);
});

test('Shizuku 设备组合函数：探测/启动重启/logcat/卸载确认与未授权降级', async () => {
  const executed = [];
  let authorized = true;
  let installed = true;
  const bridge = {
    shizuku: {
      exec: async (command) => {
        executed.push(command);
        if (!authorized) throw Object.assign(new Error('not authorized'), { code: 'SHIZUKU_NOT_AUTHORIZED' });
        if (command.includes('__UID__')) {
          return {
            exitCode: 0,
            output: [
              '__UID__2000', '__MODEL__TestPhone', '__ANDROID__15', '__SDK__35',
              installed ? '__INSTALLED__1' : '__INSTALLED__0',
              ...(installed ? ['versionName=2.0.0-beta', 'versionCode=88 targetSdk=35'] : [])
            ].join('\n')
          };
        }
        if (command.includes('logcat')) {
          if (command.includes('pidof') && executed.length % 2 === 0) {
            return { exitCode: 0, output: '__APP_NOT_RUNNING__\n12-29 E/Tag: error line\n' };
          }
          return { exitCode: 0, output: '__LOGCAT_PID__4321\n12-29 I/App: hello\n' };
        }
        if (command.startsWith('pm uninstall')) {
          installed = false;
          return { exitCode: 0, output: 'Success\n' };
        }
        if (command.startsWith('am force-stop') && command.includes('monkey')) {
          return { exitCode: 0, output: 'Events injected: 1\n' };
        }
        return { exitCode: 0, output: 'ok\n' };
      }
    }
  };

  const fb = fakeFeedback(true);
  const sz = useShizukuDevice(bridge, () => 'com.example.beta', fb);
  await sz.refreshInfo();
  assert.equal(sz.ready.value, true);
  assert.equal(sz.installed.value, true);
  assert.match(sz.installedText.value, /2\.0\.0-beta.*88/);
  assert.match(sz.deviceSummary.value, /TestPhone.*Android 15/);

  await sz.runCommand('restart', 'com.example.beta');
  assert.ok(executed.some((c) => c.startsWith('am force-stop') && c.includes('monkey')));

  await sz.captureLogcat('com.example.beta');
  assert.match(sz.logcat.value, /hello/);
  assert.match(sz.logcatNotice.value, /PID/);

  // 未确认卸载不执行
  fb.askConfirm = async () => false;
  const execCount = executed.length;
  await sz.uninstall('com.example.beta');
  assert.equal(executed.length, execCount);

  // 确认卸载后执行并刷新为未安装
  fb.askConfirm = async () => true;
  await sz.uninstall('com.example.beta');
  assert.equal(installed, false);
  assert.equal(sz.installed.value, false);

  // 取消授权后探测自动切回 adb 并给出引导
  authorized = false;
  sz.setMode('shizuku', 'com.example.beta');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(sz.ready.value, false);
  assert.match(sz.statusText.value, /详情页开启 Shizuku 权限/);
});

test('Shizuku push 安装服务：文件名防注入、直接 pm install 推送路径与结果解析', async () => {
  assert.throws(() => shizukuInstall.buildShizukuInstallCommand('../evil.apk'));
  assert.throws(() => shizukuInstall.buildShizukuInstallCommand('a/b.apk'));
  assert.throws(() => shizukuInstall.buildShizukuInstallCommand('x; id.apk'));
  assert.throws(() => shizukuInstall.buildShizukuInstallCommand('..hidden.apk'));

  const pushName = shizukuInstall.makeShizukuPushName('../../我的 应用;$(id).apk', 'ab12');
  assert.match(pushName, /^kk-ab12-[A-Za-z0-9._-]+\.apk$/);
  assert.ok(!pushName.includes('..') && !pushName.includes('/') && !pushName.includes(';'));

  const cmd = shizukuInstall.buildShizukuInstallCommand(pushName);
  assert.equal(cmd, `pm install -r '/data/local/tmp/aicode-shizuku/${pushName}' 2>&1`);

  // 带异常栈的输出提取原因行而非只展示栈帧
  const stackTraceOutput = [
    "Exception occurred while executing 'install':",
    "java.lang.IllegalArgumentException: test failure",
    '\tat android.os.Binder.shellCommand(Binder.java:1095)',
    '\tat android.content.pm.IPackageManager$Stub.onTransact(IPackageManager.java:4805)'
  ].join('\n');
  const bridged = { shizuku: { exec: async () => ({ output: stackTraceOutput, exitCode: 255, truncated: false }) } };
  const stackRes = await shizukuInstall.installApkWithShizuku(bridged, '/ws/a.apk', 'a.apk');
  assert.equal(stackRes.ok, false);
  assert.match(stackRes.message, /IllegalArgumentException: test failure/);
  assert.ok(!stackRes.message.includes('Binder.java:1095'));

  // 非 .apk（如 .xapk）直接拒绝且不发起 Shizuku 调用
  const execCalls = [];
  const bridge = {
    shizuku: {
      exec: async (command, options) => {
        execCalls.push({ command, options });
        return { output: 'Success\n', exitCode: 0, truncated: false };
      }
    }
  };
  const xapk = await shizukuInstall.installApkWithShizuku(bridge, '/ws/app.xapk', 'app.xapk');
  assert.equal(xapk.ok, false);
  assert.equal(execCalls.length, 0);

  // 成功路径透传 push 参数并带精确超时
  const okRes = await shizukuInstall.installApkWithShizuku(bridge, '/ws/app/build/app-debug.apk', 'app-debug.apk', 'fixed1');
  assert.equal(okRes.ok, true);
  assert.equal(execCalls.length, 1);
  assert.equal(execCalls[0].options.timeout, 120);
  assert.deepEqual(execCalls[0].options.push, [{ path: '/ws/app/build/app-debug.apk', name: 'kk-fixed1-app-debug.apk' }]);
  assert.equal(execCalls[0].command, "pm install -r '/data/local/tmp/aicode-shizuku/kk-fixed1-app-debug.apk' 2>&1");

  // pm install 业务失败给出针对性原因
  bridge.shizuku.exec = async () => ({ output: 'Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: existing package signatures do not match]\n', exitCode: 1, truncated: false });
  const conflict = await shizukuInstall.installApkWithShizuku(bridge, '/ws/a.apk', 'a.apk');
  assert.equal(conflict.ok, false);
  assert.match(conflict.message, /卸载旧包/);

  // Shizuku 权限异常走统一友好提示
  bridge.shizuku.exec = async () => { throw Object.assign(new Error('denied'), { code: 'SHIZUKU_NOT_AUTHORIZED' }); };
  const denied = await shizukuInstall.installApkWithShizuku(bridge, '/ws/a.apk', 'a.apk');
  assert.equal(denied.ok, false);
  assert.match(denied.message, /详情页开启 Shizuku 权限/);
});

test('useSystemActions Shizuku 模式：成功与失败均只走 Shizuku，不调系统安装器', async () => {
  const openCalls = [];
  const szCalls = [];
  let szBehavior = async () => ({ output: 'Success\n', exitCode: 0, truncated: false });
  const bridge = {
    ui: {
      openFile: async (path, opts) => { openCalls.push([path, opts]); return { ok: true, install: true }; }
    },
    shizuku: {
      exec: async (command, options) => { szCalls.push({ command, options }); return szBehavior(command, options); }
    }
  };
  const fb = fakeFeedback(true);
  const sys = useSystemActions(bridge, fb);
  const apk = { name: 'app-debug.apk', path: '/ws/app/build/app-debug.apk', extension: 'apk' };

  await sys.installApk(apk, 'shizuku');
  assert.equal(szCalls.length, 1);
  assert.equal(openCalls.length, 0);
  assert.match(sys.lastMessage.value, /已通过 Shizuku 安装成功/);
  assert.equal(sys.busy.value, false);

  szBehavior = async () => ({ output: 'Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE]\n', exitCode: 1, truncated: false });
  const failRes = await sys.installApkForRun(apk, 'shizuku');
  assert.equal(failRes.ok, false);
  assert.equal(openCalls.length, 0);
  assert.match(failRes.output, /卸载旧包/);
});
