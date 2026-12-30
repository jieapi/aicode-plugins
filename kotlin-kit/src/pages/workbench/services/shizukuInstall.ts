import { shellQuote } from '../domain/planner';
import type { HostBridge } from './host';
import { describeShizukuFailure } from './shizuku';

export const SHIZUKU_PUSH_DIR = '/data/local/tmp/aicode-shizuku';

export interface ShizukuInstallResult {
  ok: boolean;
  message: string;
}

export function makeShizukuPushName(fileName: string, nonce: string): string {
  const base = fileName.split(/[\\/]/).pop() || 'app.apk';
  const stem = base.replace(/\.apk$/i, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[^A-Za-z0-9]+/, '') || 'app';
  const cleanNonce = nonce.replace(/[^A-Za-z0-9]/g, '') || 'run';
  return `kk-${cleanNonce}-${stem.slice(0, 80)}.apk`;
}

export function buildShizukuInstallCommand(remoteName: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.apk$/.test(remoteName) || remoteName.includes('..')) {
    throw new Error(`无效的 Shizuku 临时文件名：${remoteName}`);
  }
  return `pm install -r ${shellQuote(`${SHIZUKU_PUSH_DIR}/${remoteName}`)} 2>&1`;
}

function explainPmFailure(output: string): string {
  const rawLines = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const fullText = rawLines.join(' ');
  const messageLines = rawLines.filter((line) => !/^at\s/.test(line) && !line.startsWith('...'));
  const cause = (messageLines.join(' ') || fullText).slice(0, 260) || '未返回错误详情';
  if (fullText.includes('INSTALL_FAILED_UPDATE_INCOMPATIBLE') || fullText.includes('INSTALL_FAILED_ALREADY_EXISTS')) {
    return `签名与已安装应用冲突，可在「设备控制」卸载旧包后重试（${cause}）`;
  }
  if (fullText.includes('INSTALL_FAILED_NO_CERTIFICATES') || fullText.includes('INSTALL_PARSE_FAILED_NO_CERTIFICATES')) {
    return `APK 未签名或签名无效，请改用 Debug 变体或先配置签名（${cause}）`;
  }
  if (fullText.includes('INSTALL_FAILED_VERSION_DOWNGRADE')) {
    return `设备上已安装更高版本，拒绝降级安装（${cause}）`;
  }
  if (fullText.includes('INSTALL_FAILED_USER_RESTRICTED')) {
    return `系统策略禁止 shell 安装应用（${cause}）`;
  }
  return `Shizuku 安装失败：${cause}`;
}

export async function installApkWithShizuku(
  bridge: HostBridge,
  path: string,
  fileName: string,
  nonce = Math.random().toString(36).slice(2, 10)
): Promise<ShizukuInstallResult> {
  if (!path.toLowerCase().endsWith('.apk')) {
    return { ok: false, message: 'Shizuku 安装仅支持单个 .apk 文件，.apks/.xapk 请改用系统安装' };
  }

  const remoteName = makeShizukuPushName(fileName, nonce);
  const command = buildShizukuInstallCommand(remoteName);
  try {
    const result = await bridge.shizuku.exec(command, {
      timeout: 120,
      push: [{ path, name: remoteName }]
    });
    const output = (result.output || '').trim();
    const ok = result.exitCode === 0 && /\bSuccess\b/i.test(output);
    return { ok, message: ok ? '已通过 Shizuku 安装成功（免系统安装器）' : explainPmFailure(output) };
  } catch (caught) {
    return { ok: false, message: describeShizukuFailure(caught) };
  }
}
