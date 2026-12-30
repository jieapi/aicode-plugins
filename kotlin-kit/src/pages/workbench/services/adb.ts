import { shellQuote } from '../domain/planner';
import type { HostBridge } from './host';

export function isValidDeviceAddress(address: string): boolean {
  return /^\[[0-9a-fA-F:]+\]:\d{1,5}$|^[A-Za-z0-9_.-]+:\d{1,5}$/.test(address.trim());
}

export function isValidPairCode(code: string): boolean {
  return /^\d{4,8}$/.test(code.trim());
}

export function buildAdbConnectCommand(
  adbPath: string,
  address: string,
  pairCode?: string
): string {
  const adb = shellQuote(adbPath || 'adb');
  const target = address.trim();
  const connect = pairCode !== undefined
    ? `${adb} pair ${shellQuote(target)} ${shellQuote(pairCode.trim())} && ${adb} connect ${shellQuote(target)}`
    : `${adb} connect ${shellQuote(target)}`;
  return `${adb} start-server >/dev/null 2>&1 || true; ${connect}; ${adb} devices -l 2>&1`;
}

export function buildAdbDevicesCommand(adbPath: string, address: string): string {
  const adb = shellQuote(adbPath || 'adb');
  const target = address.trim();
  const connect = target && target.includes(':') ? `${adb} connect ${shellQuote(target)}; ` : '';
  return `${adb} start-server >/dev/null 2>&1 || true; ${connect}${adb} devices -l 2>&1`;
}

export function buildAdbRunCommand(adbPath: string, serial: string, args: string): string {
  const adb = shellQuote(adbPath || 'adb');
  const target = serial.trim();
  const connect = target.includes(':')
    ? `${adb} connect ${shellQuote(target)} >/dev/null 2>&1 || true; `
    : '';
  const selector = target ? ` -s ${shellQuote(target)}` : '';
  return `${adb} start-server >/dev/null 2>&1 || true; ${connect}${adb}${selector} ${args} 2>&1`;
}

export async function execAdb(
  bridge: HostBridge,
  adbPath: string,
  serial: string,
  args: string,
  timeout = 45
): Promise<{ output: string; exitCode: number | null }> {
  const result = await bridge.bash(buildAdbRunCommand(adbPath, serial, args), { timeout });
  return { output: result.output, exitCode: result.exitCode };
}
