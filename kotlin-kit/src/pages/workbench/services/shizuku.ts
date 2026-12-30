import { shellQuote } from '../domain/planner';
import { errorCode, errorMessage, type HostBridge } from './host';

export interface ShizukuInfo {
  uid: number | null;
  model: string;
  androidRelease: string;
  sdk: string;
  installed: boolean | null;
  versionName: string;
  versionCode: string;
}

export function isValidAndroidPackage(value: string): boolean {
  const v = value.trim();
  return v.length > 0 && v.length <= 255 && /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(v);
}

function checkedPackage(pkg: string): string {
  const value = pkg.trim();
  if (!isValidAndroidPackage(value)) throw new Error(`无效的 Android 包名：${value || '(空)'}`);
  return value;
}

export function buildShizukuInfoCommand(packageName?: string): string {
  const lines = [
    'echo "__UID__$(id -u)"',
    'echo "__MODEL__$(getprop ro.product.model)"',
    'echo "__ANDROID__$(getprop ro.build.version.release)"',
    'echo "__SDK__$(getprop ro.build.version.sdk)"'
  ];
  if (packageName && isValidAndroidPackage(packageName)) {
    const pkg = shellQuote(packageName.trim());
    lines.push(
      `P=${pkg}`,
      'PM=$(pm path "$P" 2>/dev/null | head -n 1)',
      'if [ -n "$PM" ]; then',
      '  echo "__INSTALLED__1"',
      '  dumpsys package "$P" 2>/dev/null | grep -E "versionName=|versionCode=" | head -n 4',
      'else',
      '  echo "__INSTALLED__0"',
      'fi'
    );
  }
  return lines.join('\n');
}

export function parseShizukuInfo(output: string): ShizukuInfo {
  const lines = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const after = (tag: string) => lines.find((line) => line.startsWith(tag))?.slice(tag.length).trim() || '';
  const uidRaw = after('__UID__');
  const uid = /^\d+$/.test(uidRaw) ? Number(uidRaw) : null;
  const installedRaw = after('__INSTALLED__');
  const versionLine = lines.find((line) => line.startsWith('versionName='));
  const codeLine = lines.find((line) => line.startsWith('versionCode='));

  return {
    uid,
    model: after('__MODEL__'),
    androidRelease: after('__ANDROID__'),
    sdk: after('__SDK__'),
    installed: installedRaw === '1' ? true : installedRaw === '0' ? false : null,
    versionName: versionLine ? versionLine.slice('versionName='.length).split(/\s+/)[0] : '',
    versionCode: codeLine ? codeLine.slice('versionCode='.length).split(/\s+/)[0] : ''
  };
}

export function buildShizukuLaunchCommand(packageName: string, restart = false): string {
  const pkg = shellQuote(checkedPackage(packageName));
  return restart
    ? `am force-stop ${pkg}; sleep 0.3; monkey -p ${pkg} -c android.intent.category.LAUNCHER 1 2>&1`
    : `monkey -p ${pkg} -c android.intent.category.LAUNCHER 1 2>&1`;
}

export function buildShizukuForceStopCommand(packageName: string): string {
  return `am force-stop ${shellQuote(checkedPackage(packageName))}`;
}

export function buildShizukuUninstallCommand(packageName: string): string {
  return `pm uninstall ${shellQuote(checkedPackage(packageName))}`;
}

export function buildShizukuLogcatCommand(packageName?: string): string {
  if (packageName && isValidAndroidPackage(packageName)) {
    const pkg = shellQuote(packageName.trim());
    return [
      `P=$(pidof ${pkg} 2>/dev/null)`,
      'set -- $P',
      'if [ -n "$1" ]; then',
      '  echo "__LOGCAT_PID__$1"',
      '  logcat -d --pid="$1" -t 500 -v threadtime 2>&1',
      'else',
      '  echo "__APP_NOT_RUNNING__"',
      "  logcat -d -t 300 -v threadtime '*:E' 2>&1",
      'fi'
    ].join('\n');
  }
  return 'logcat -d -t 500 -v threadtime 2>&1';
}

export function describeShizukuFailure(errorOrText: unknown): string {
  const code = errorCode(errorOrText);
  const msg = errorMessage(errorOrText).trim();
  const lower = `${code} ${msg}`.toLowerCase();
  if (code === 'SHIZUKU_NOT_DECLARED') return '插件未声明 Shizuku（请重新导入最新安装包）';
  if (code === 'SHIZUKU_NOT_AUTHORIZED') {
    return '未开启本插件的 Shizuku 权限：请到「设置 → 插件 → Kotlin Kit」详情页开启 Shizuku 权限';
  }
  if (lower.includes('未就绪') || lower.includes('未运行') || lower.includes('not running') || lower.includes('shizuku') || code.includes('SERVICE_UNAVAILABLE')) {
    return 'Shizuku 服务未就绪：请确认手机已启动 Shizuku，并在 AiCode「设置 → 软件权限 → Shizuku」中完成授权';
  }
  return `Shizuku 调用失败：${msg.slice(0, 120) || code || '未知错误'}`;
}

export async function execShizuku(bridge: HostBridge, command: string, timeout = 30): Promise<{ output: string; exitCode: number | null }> {
  const result = await bridge.shizuku.exec(command, { timeout });
  return { output: result.output || '', exitCode: result.exitCode };
}
