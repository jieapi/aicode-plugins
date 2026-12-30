import { errorCode, errorMessage, type HostBridge, type OpenFileOptions } from './host';

const APK_MIME = 'application/vnd.android.package-archive';

export interface SystemOpenResult {
  ok: boolean;
  message: string;
}

function mapOpenError(code: string, message: string): string {
  if (code === 'INSTALL_PERMISSION_REQUIRED') {
    return '需要「安装未知应用」权限：已跳转系统设置，请允许后重新点击安装';
  }
  if (code === 'NO_ACTIVITY') return '手机上没有能处理安装包的系统应用';
  if (message.includes('前台')) return '请回到 AiCode 前台后再拉起系统安装器';
  return message.slice(0, 140) || '系统未能调起安装器';
}

export async function installApkWithSystem(bridge: HostBridge, path: string, name: string): Promise<SystemOpenResult> {
  if (typeof bridge.ui.openFile !== 'function') {
    return { ok: false, message: '当前宿主不支持 ui.openFile，请复制 APK 路径后用系统文件管理器安装' };
  }
  const opts: OpenFileOptions = { name, mimeType: APK_MIME, channel: 'follow' };
  try {
    const result = await bridge.ui.openFile(path, opts) as { ok: boolean; code?: string; message?: string };
    if (result && result.ok) {
      return { ok: true, message: '已调起系统安装器，请在手机弹窗中确认安装' };
    }
    return { ok: false, message: mapOpenError(result?.code || '', result?.message || '') };
  } catch (caught) {
    return { ok: false, message: mapOpenError(errorCode(caught), errorMessage(caught)) };
  }
}
