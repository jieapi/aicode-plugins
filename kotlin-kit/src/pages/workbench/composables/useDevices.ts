import { ref } from 'vue';
import type { ArtifactItem, DeviceItem } from '../domain/types';
import { shellQuote } from '../domain/planner';
import { buildAiFixPrompt, cleanTerminalOutput, parseAdbDevices } from '../domain/output';
import {
  buildAdbConnectCommand,
  buildAdbDevicesCommand,
  execAdb,
  isValidDeviceAddress,
  isValidPairCode
} from '../services/adb';
import { deliverPromptToChat } from '../services/chatDraft';
import { errorMessage, type HostBridge, type PageContext } from '../services/host';
import type { StatePersistence } from '../services/stateStore';
import type { Feedback } from './useFeedback';

export interface DevicesDeps {
  bridge: HostBridge;
  getContext: () => PageContext | null;
  getAdbPath: () => string;
  getPackageName: () => string;
  persistence: StatePersistence;
  feedback: Feedback;
}

export function useDevices({ bridge, getContext, getAdbPath, getPackageName, persistence, feedback }: DevicesDeps) {
  const address = ref('');
  const devices = ref<DeviceItem[]>([]);
  const selectedSerial = ref('');
  const busy = ref(false);
  const status = ref('');
  const output = ref('');
  const logcat = ref('');
  const actionMessage = ref('');

  function loadAddressForWorkspace(workspace: string): void {
    address.value = persistence.state.deviceTargets[workspace] || address.value;
  }

  async function refresh(manual = false): Promise<void> {
    if (busy.value) return;
    busy.value = true;
    status.value = '正在检查 adb 连接…';
    try {
      const result = await bridge.bash(buildAdbDevicesCommand(getAdbPath(), address.value), { timeout: 30 });
      output.value = result.output;
      const found = parseAdbDevices(result.output);
      devices.value = found;
      const ready = found.filter((item) => item.state === 'device');
      if (!selectedSerial.value || !found.some((item) => item.serial === selectedSerial.value)) {
        selectedSerial.value = ready[0]?.serial || found[0]?.serial || address.value;
      }
      status.value = ready.length > 0
        ? `${ready.length} 台设备在线`
        : found.length > 0 ? '设备离线或未授权' : '未发现已连接设备';
      if (manual) feedback.toast(status.value);
    } catch (caught) {
      status.value = `设备检查失败：${errorMessage(caught)}`;
    } finally {
      busy.value = false;
    }
  }

  async function connectOrPair(mode: 'connect' | 'pair', rawAddress: string, pairCode: string): Promise<void> {
    const target = rawAddress.trim();
    if (!isValidDeviceAddress(target)) {
      feedback.toast('地址格式应为 IP:端口，例如 127.0.0.1:40001');
      return;
    }
    if (mode === 'pair' && !isValidPairCode(pairCode)) {
      feedback.toast('配对码需为 4～8 位数字');
      return;
    }
    address.value = target;
    const workspace = getContext()?.workspace;
    if (workspace) {
      persistence.state.deviceTargets[workspace] = target;
      persistence.schedule();
    }

    busy.value = true;
    status.value = mode === 'pair' ? '正在配对并连接…' : '正在连接设备…';
    try {
      const result = await bridge.bash(
        buildAdbConnectCommand(getAdbPath(), target, mode === 'pair' ? pairCode : undefined),
        { timeout: 60 }
      );
      output.value = result.output;
      const found = parseAdbDevices(result.output);
      devices.value = found;
      const ready = found.find((item) => item.serial === target && item.state === 'device') ||
        found.find((item) => item.state === 'device');
      if (ready) selectedSerial.value = ready.serial;
      status.value = ready
        ? `已连接 ${ready.model || ready.serial}`
        : '连接未成功：确认无线调试端口未过期且已完成配对';
      feedback.toast(status.value);
    } catch (caught) {
      status.value = `连接失败：${errorMessage(caught)}`;
    } finally {
      busy.value = false;
    }
  }

  async function installApk(item?: ArtifactItem | null): Promise<void> {
    if (!item || busy.value) return;
    if (!item.name.toLowerCase().endsWith('.apk')) {
      feedback.toast('仅 APK 文件可通过 adb 直接安装');
      return;
    }
    busy.value = true;
    actionMessage.value = '正在安装 APK 到设备…';
    try {
      const result = await execAdb(bridge, getAdbPath(), selectedSerial.value, `install -r ${shellQuote(item.path)}`, 180);
      actionMessage.value = result.output.trim();
      status.value = /success/i.test(result.output) ? 'APK 安装成功' : 'APK 安装未成功，请查看输出';
      feedback.toast(status.value);
    } catch (caught) {
      actionMessage.value = `安装失败：${errorMessage(caught)}`;
      feedback.toast('安装失败，请检查无线调试连接');
    } finally {
      busy.value = false;
    }
  }

  async function launchPackage(pkg?: string): Promise<{ output: string; ok: boolean }> {
    const packageName = (pkg || getPackageName()).trim();
    if (!packageName) return { output: '未识别 applicationId，无法启动应用。', ok: false };
    try {
      const result = await execAdb(
        bridge, getAdbPath(), selectedSerial.value,
        `shell monkey -p ${shellQuote(packageName)} -c android.intent.category.LAUNCHER 1`, 30
      );
      return { output: result.output, ok: result.exitCode === null || result.exitCode === 0 };
    } catch (caught) {
      return { output: errorMessage(caught), ok: false };
    }
  }

  async function launchOnDevice(): Promise<void> {
    if (busy.value) return;
    if (!getPackageName()) {
      feedback.toast('未识别应用包名，请确认 defaultConfig.applicationId');
      return;
    }
    busy.value = true;
    try {
      const result = await launchPackage();
      output.value = result.output;
      status.value = result.ok ? '已发送应用启动指令' : '启动指令执行失败';
      actionMessage.value = result.output.trim();
      feedback.toast(status.value);
    } finally {
      busy.value = false;
    }
  }

  async function captureLogcat(): Promise<void> {
    if (busy.value) return;
    busy.value = true;
    status.value = '正在抓取最近 500 行 logcat…';
    try {
      const result = await execAdb(bridge, getAdbPath(), selectedSerial.value, 'logcat -d -t 500 -v threadtime', 45);
      logcat.value = cleanTerminalOutput(result.output);
      status.value = logcat.value.trim() ? '已抓取 logcat（500 行）' : '未获取到日志';
    } catch (caught) {
      status.value = `logcat 失败：${errorMessage(caught)}`;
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
      command: 'adb logcat -d -t 500 -v threadtime',
      exitCode: null,
      diagnostics: [],
      testReport: null,
      logText: '',
      logcatText: logcat.value
    });
    await deliverPromptToChat(bridge, prompt, getContext()?.sessionId, '日志分析提示词已放入聊天输入框');
  }

  return {
    address, devices, selectedSerial, busy, status, output, logcat, actionMessage,
    loadAddressForWorkspace, refresh, connectOrPair, installApk,
    launchPackage, launchOnDevice, captureLogcat, analyzeLogcat
  };
}

export type DevicesState = ReturnType<typeof useDevices>;
