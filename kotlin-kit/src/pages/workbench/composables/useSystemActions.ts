import { ref } from 'vue';
import type { ArtifactItem } from '../domain/types';
import { installApkWithSystem } from '../services/systemFile';
import { installApkWithShizuku } from '../services/shizukuInstall';
import type { HostBridge } from '../services/host';
import type { Feedback } from './useFeedback';

export function useSystemActions(bridge: HostBridge, feedback: Feedback) {
  const busy = ref(false);
  const lastMessage = ref('');

  async function confirmUnsigned(apk: ArtifactItem, method: 'system' | 'shizuku'): Promise<boolean> {
    if (!/unsigned/i.test(apk.name)) return true;
    const tail = method === 'shizuku' ? '仍要尝试通过 Shizuku 安装吗？' : '仍要尝试调起系统安装器吗？';
    return feedback.askConfirm({
      title: '当前 APK 未签名',
      message: `${apk.name} 带有 unsigned 标记：release 类变体未配置签名时会产出未签名包，无法直接安装。建议构建 Debug 变体，或在 build.gradle 中配置签名。${tail}`,
      confirmText: '仍尝试安装'
    });
  }

  async function runInstall(apk: ArtifactItem, method: 'system' | 'shizuku'): Promise<{ output: string; ok: boolean }> {
    if (method === 'shizuku') {
      const sz = await installApkWithShizuku(bridge, apk.path, apk.name);
      lastMessage.value = sz.message;
      return { output: sz.ok ? `${sz.message}\n文件：${apk.path}` : sz.message, ok: sz.ok };
    }
    const result = await installApkWithSystem(bridge, apk.path, apk.name);
    lastMessage.value = result.message;
    return { output: `${result.message}\n文件：${apk.path}`, ok: result.ok };
  }

  async function installApkForRun(
    apk: ArtifactItem | null,
    method: 'system' | 'shizuku' = 'system'
  ): Promise<{ output: string; ok: boolean }> {
    if (!apk) return { output: '未找到当前变体的 APK 构建产物，请先到「产物」页确认输出。', ok: false };
    if (!(await confirmUnsigned(apk, method))) {
      return { output: '已取消安装：APK 未签名（可改用 Debug 变体或配置签名后重试）。', ok: false };
    }
    return runInstall(apk, method);
  }

  async function installApk(item?: ArtifactItem | null, method: 'system' | 'shizuku' = 'system'): Promise<void> {
    if (busy.value || !item) return;
    busy.value = true;
    try {
      const result = await installApkForRun(item, method);
      feedback.toast(result.output.split('\n')[0]);
    } finally {
      busy.value = false;
    }
  }

  return { busy, lastMessage, installApk, installApkForRun };
}

export type SystemActions = ReturnType<typeof useSystemActions>;
