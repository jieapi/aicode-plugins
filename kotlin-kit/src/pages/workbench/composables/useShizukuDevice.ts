import { ref } from 'vue';
import { cleanTerminalOutput } from '../domain/output';
import { buildAiFixPrompt } from '../domain/output';
import {
  buildShizukuForceStopCommand,
  buildShizukuInfoCommand,
  buildShizukuLaunchCommand,
  buildShizukuLogcatCommand,
  buildShizukuUninstallCommand,
  describeShizukuFailure,
  execShizuku,
  isValidAndroidPackage,
  parseShizukuInfo,
  type ShizukuInfo
} from '../services/shizuku';
import { deliverPromptToChat } from '../services/chatDraft';
import type { HostBridge } from '../services/host';
import type { Feedback } from './useFeedback';

export function useShizukuDevice(bridge: HostBridge, getPackageName: () => string, feedback: Feedback) {
  const mode = ref<'shizuku' | 'adb'>('shizuku');
  const ready = ref(false);
  const checked = ref(false);
  const checking = ref(false);
  const busy = ref(false);
  const statusText = ref('尚未检测 Shizuku');
  const deviceSummary = ref('');
  const installed = ref<boolean | null>(null);
  const installedText = ref('');
  const output = ref('');
  const logcat = ref('');
  const logcatNotice = ref('');

  let lastCheckedAt = 0;

  function applyInfo(info: ShizukuInfo): void {
    ready.value = info.uid !== null;
    const parts: string[] = [];
    if (info.model) parts.push(info.model);
    if (info.androidRelease) parts.push(`Android ${info.androidRelease}`);
    if (info.sdk) parts.push(`SDK ${info.sdk}`);
    deviceSummary.value = parts.join(' · ');

    installed.value = info.installed;
    if (info.installed === true) {
      const ver = info.versionName ? `版本 ${info.versionName}` : '版本未知';
      const code = info.versionCode ? ` (${info.versionCode})` : '';
      installedText.value = `已安装 · ${ver}${code}`;
    } else if (info.installed === false) {
      installedText.value = '设备上未安装此包（可直接共存安装）';
    } else {
      installedText.value = '';
    }
  }

  async function probe(pkg: string, autoSelectMode: boolean, force = false): Promise<void> {
    if (checking.value) return;
    if (!force && checked.value && Date.now() - lastCheckedAt < 20000) return;
    checking.value = true;
    try {
      const result = await execShizuku(bridge, buildShizukuInfoCommand(pkg), 15);
      if (result.exitCode === 0) {
        const info = parseShizukuInfo(result.output);
        applyInfo(info);
        if (info.uid !== null) {
          statusText.value = `Shizuku 已就绪（uid ${info.uid}）`;
          if (autoSelectMode) mode.value = 'shizuku';
        } else {
          ready.value = false;
          statusText.value = describeShizukuFailure(result.output);
          if (autoSelectMode) mode.value = 'adb';
        }
      } else {
        ready.value = false;
        installed.value = null;
        installedText.value = '';
        statusText.value = describeShizukuFailure(result.output || '命令返回非零状态');
        if (autoSelectMode) mode.value = 'adb';
      }
    } catch (caught) {
      ready.value = false;
      installed.value = null;
      installedText.value = '';
      statusText.value = describeShizukuFailure(caught);
      if (autoSelectMode) mode.value = 'adb';
    } finally {
      checking.value = false;
      checked.value = true;
      lastCheckedAt = Date.now();
    }
  }

  function onPanelOpen(pkg: string): void {
    void probe(pkg, true, false);
  }

  function setMode(next: 'shizuku' | 'adb', pkg: string): void {
    mode.value = next;
    if (next === 'shizuku') void probe(pkg, false, true);
  }

  async function refreshInfo(pkg = ''): Promise<void> {
    await probe(pkg.trim() || getPackageName(), false, true);
    feedback.toast(ready.value ? '已刷新安装状态' : statusText.value);
  }

  async function launchForRun(pkg: string): Promise<{ output: string; ok: boolean }> {
    if (!isValidAndroidPackage(pkg)) return { output: '应用包名无效，无法通过 Shizuku 启动。', ok: false };
    try {
      const result = await execShizuku(bridge, buildShizukuLaunchCommand(pkg), 25);
      const text = result.output.trim();
      const ok = result.exitCode === 0 && !/No activities found|Exception|Error:/i.test(text);
      return { output: text || (ok ? '已通过 Shizuku 启动应用' : '启动命令未成功'), ok };
    } catch (caught) {
      return { output: describeShizukuFailure(caught), ok: false };
    }
  }

  async function runCommand(action: 'launch' | 'restart' | 'stop', pkg = ''): Promise<void> {
    if (busy.value) return;
    const target = pkg.trim() || getPackageName().trim();
    if (!ready.value) {
      feedback.toast(statusText.value);
      return;
    }
    busy.value = true;
    try {
      const command = action === 'stop' ? buildShizukuForceStopCommand(target) : buildShizukuLaunchCommand(target, action === 'restart');
      const result = await execShizuku(bridge, command, 25);
      const text = cleanTerminalOutput(result.output).trim();
      output.value = text;
      const ok = action === 'stop'
        ? result.exitCode === 0
        : result.exitCode === 0 && !/No activities found|Exception/i.test(text);
      const label = action === 'stop' ? '已强制停止应用' : action === 'restart' ? '已重启应用' : '已启动应用';
      feedback.toast(ok ? label : `操作未成功${text ? '，请查看输出' : ''}`);
    } catch (caught) {
      output.value = describeShizukuFailure(caught);
      feedback.toast('Shizuku 操作失败');
    } finally {
      busy.value = false;
    }
  }

  async function captureLogcat(pkg = ''): Promise<void> {
    if (busy.value) return;
    const target = pkg.trim() || getPackageName().trim();
    if (!ready.value) {
      feedback.toast(statusText.value);
      return;
    }
    busy.value = true;
    try {
      const result = await execShizuku(bridge, buildShizukuLogcatCommand(target), 45);
      const text = cleanTerminalOutput(result.output);
      logcat.value = text.replace(/^__LOGCAT_PID__\d+\r?\n|^__APP_NOT_RUNNING__\r?\n/m, '').trim();
      logcatNotice.value = text.includes('__APP_NOT_RUNNING__')
        ? '当前应用进程未运行，已改为显示系统最近 300 行 Error 日志；可先「启动应用」再抓取。'
        : `已按当前包进程的 PID 过滤抓取（${target || '全部日志'}）`;
      statusText.value = 'logcat 抓取完成';
    } catch (caught) {
      statusText.value = describeShizukuFailure(caught);
      feedback.toast('抓取 logcat 失败');
    } finally {
      busy.value = false;
    }
  }

  async function uninstall(pkg = ''): Promise<void> {
    const target = pkg.trim() || getPackageName().trim();
    if (busy.value || !ready.value || !isValidAndroidPackage(target)) return;
    const confirmed = await feedback.askConfirm({
      title: `卸载 ${target}？`,
      message: '将使用 Shizuku 卸载设备上的这个包及其应用数据。不会删除工作区源码或已构建的 APK 文件。',
      confirmText: '卸载'
    });
    if (!confirmed) return;

    busy.value = true;
    try {
      const result = await execShizuku(bridge, buildShizukuUninstallCommand(target), 60);
      output.value = result.output.trim();
      const ok = result.exitCode === 0 && output.value.includes('Success');
      feedback.toast(ok ? '已卸载所选包' : `卸载未成功：${output.value.slice(0, 80)}`);
      if (ok) await probe(target, false, true);
    } catch (caught) {
      feedback.toast(describeShizukuFailure(caught));
    } finally {
      busy.value = false;
    }
  }

  async function analyzeLogcat(contextInfo: {
    workspaceRoot: string; projectRoot: string; modulePath: string; variantName: string;
  }): Promise<void> {
    if (!logcat.value.trim()) {
      feedback.toast('请先抓取 logcat');
      return;
    }
    const prompt = buildAiFixPrompt({
      ...contextInfo,
      command: 'shizuku logcat (package pid filter)',
      exitCode: null,
      diagnostics: [],
      testReport: null,
      logText: '',
      logcatText: logcat.value
    });
    await deliverPromptToChat(bridge, prompt, undefined, '日志分析提示词已放入聊天输入框');
  }

  return {
    mode, ready, checking, busy, statusText, deviceSummary, installed, installedText,
    output, logcat, logcatNotice,
    onPanelOpen, setMode, refreshInfo, runCommand, captureLogcat, uninstall, analyzeLogcat, launchForRun
  };
}

export type ShizukuDevice = ReturnType<typeof useShizukuDevice>;
