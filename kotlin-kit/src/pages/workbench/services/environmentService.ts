import type { EnvironmentInfo } from '../domain/types';
import type { HostBridge } from './host';

export function emptyEnvironment(): EnvironmentInfo {
  return {
    javaPresent: false,
    javaVersionLine: '',
    javaMajor: null,
    javaHome: '',
    sdkDir: '',
    platforms: [],
    buildTools: [],
    adbPath: '',
    systemGradle: '',
    cachedGradle: '',
    arch: '',
    isArm64: false,
    hasAapt2Override: false,
    localSdkDir: '',
    hasLocalProperties: false
  };
}

export function parseJavaMajorFromLine(line: string): number | null {
  const version = line.match(/version\s+"([^"]+)"/)?.[1];
  if (!version) return null;
  const parts = version.split('.');
  const major = Number(parts[0] === '1' ? parts[1] : parts[0]);
  return Number.isInteger(major) && major > 0 ? major : null;
}

export function parseEnvironmentProbe(output: string): EnvironmentInfo {
  const next = emptyEnvironment();
  const lines = output.split(/\r?\n/);
  next.javaPresent = lines.includes('__JAVA_PRESENT__1');
  const valueOf = (prefix: string) => lines.find((line) => line.startsWith(prefix))?.slice(prefix.length).trim() || '';
  next.javaVersionLine = valueOf('__JAVA_LINE__');
  next.javaHome = valueOf('__JAVA_HOME__');
  next.sdkDir = valueOf('__SDK_DIR__');
  next.adbPath = valueOf('__ADB__') || (next.sdkDir ? `${next.sdkDir}/platform-tools/adb` : 'adb');
  next.systemGradle = valueOf('__GRADLE__');
  next.cachedGradle = valueOf('__CACHED_GRADLE__');
  next.arch = valueOf('__ARCH__');
  next.isArm64 = next.arch === 'aarch64' || next.arch === 'arm64';
  next.javaMajor = parseJavaMajorFromLine(next.javaVersionLine);
  next.hasAapt2Override = lines.includes('__AAPT2_OVERRIDE__1');
  next.platforms = lines
    .filter((line) => line.startsWith('__PLATFORM__'))
    .map((line) => line.slice('__PLATFORM__'.length).trim())
    .filter(Boolean)
    .sort((a, b) => Number(b) - Number(a) || a.localeCompare(b));
  next.buildTools = lines
    .filter((line) => line.startsWith('__BUILD_TOOLS__'))
    .map((line) => line.slice('__BUILD_TOOLS__'.length).trim())
    .filter(Boolean);
  return next;
}

const PROBE_SCRIPT = [
  'if command -v java >/dev/null 2>&1; then',
  '  echo "__JAVA_PRESENT__1"',
  '  java -version 2>&1 | head -n 1 | sed "s/^/__JAVA_LINE__/"',
  '  J_BIN=$(command -v java)',
  '  J_REAL=$(readlink -f "$J_BIN" 2>/dev/null || echo "$J_BIN")',
  '  echo "__JAVA_HOME__$(dirname "$(dirname "$J_REAL")")"',
  'else',
  '  echo "__JAVA_PRESENT__0"',
  'fi',
  'SDK=""',
  'for candidate in "$ANDROID_HOME" "$ANDROID_SDK_ROOT" "$HOME/android/sdk" "/opt/android-sdk"; do',
  '  if [ -n "$candidate" ] && [ -d "$candidate/platforms" ]; then SDK="$candidate"; break; fi',
  'done',
  'if [ -z "$SDK" ] && [ -r /etc/profile.d/aicode-android.sh ]; then',
  '  . /etc/profile.d/aicode-android.sh >/dev/null 2>&1',
  '  for candidate in "$ANDROID_HOME" "$ANDROID_SDK_ROOT" "$HOME/android/sdk"; do',
  '    if [ -n "$candidate" ] && [ -d "$candidate/platforms" ]; then SDK="$candidate"; break; fi',
  '  done',
  'fi',
  'echo "__SDK_DIR__$SDK"',
  'if [ -n "$SDK" ]; then',
  '  for p in "$SDK"/platforms/android-*; do [ -d "$p" ] && echo "__PLATFORM__$(basename "$p" | sed "s/android-//")"; done',
  '  for b in "$SDK"/build-tools/*; do [ -d "$b" ] && echo "__BUILD_TOOLS__$(basename "$b")"; done',
  '  if [ -x "$SDK/platform-tools/adb" ]; then echo "__ADB__$(command -v adb 2>/dev/null || echo "$SDK/platform-tools/adb")"; fi',
  'fi',
  'if command -v adb >/dev/null 2>&1; then echo "__ADB__$(command -v adb)"; fi',
  'if command -v gradle >/dev/null 2>&1; then echo "__GRADLE__$(command -v gradle)"; fi',
  'CACHED=$(find "$HOME/.gradle/wrapper/dists" -type f -path "*/bin/gradle" 2>/dev/null | head -n 1)',
  '[ -n "$CACHED" ] && echo "__CACHED_GRADLE__$CACHED"',
  'if grep -q "aapt2FromMavenOverride" "$HOME/.gradle/gradle.properties" 2>/dev/null; then echo "__AAPT2_OVERRIDE__1"; fi',
  'echo "__ARCH__$(uname -m)"'
].join('\n');

export async function fetchEnvironment(bridge: HostBridge): Promise<EnvironmentInfo> {
  const result = await bridge.bash(PROBE_SCRIPT, { timeout: 30 });
  if (result.exitCode === null) {
    const env = emptyEnvironment();
    env.javaVersionLine = result.output.trim();
    return env;
  }
  return parseEnvironmentProbe(result.output);
}
