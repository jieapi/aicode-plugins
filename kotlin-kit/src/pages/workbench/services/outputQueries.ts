import type { ArtifactItem, GradleProject, TestReport } from '../domain/types';
import { parseFindArtifacts } from '../domain/output';
import { parseJUnitReports } from '../domain/junit';
import { shellQuote } from '../domain/planner';
import { buildXmlBatchScript, parseXmlBatchOutput, readTextPathsBatched } from './batchFs';
import type { HostBridge } from './host';

export async function queryProjectArtifacts(
  bridge: HostBridge,
  project: GradleProject
): Promise<ArtifactItem[]> {
  const moduleDirs = project.modules.slice(0, 18).map((module) => module.dir);
  if (!moduleDirs.includes(project.rootPath)) moduleDirs.unshift(project.rootPath);
  const bases = Array.from(new Set(moduleDirs.flatMap((dir) => [`${dir}/build/outputs`, `${dir}/build/libs`]))).slice(0, 40);
  const targets = bases.map(shellQuote).join(' ');
  const command = `find ${targets} -maxdepth 5 -type f \\( -name '*.apk' -o -name '*.aab' -o -name '*.jar' \\) -printf '%T@|%s|%p\\n' 2>/dev/null || true`;
  const result = await bridge.bash(command, { timeout: 30 });
  return parseFindArtifacts(result.output);
}

export async function queryTestReport(
  bridge: HostBridge,
  moduleDir: string,
  expectedDirs: string[]
): Promise<TestReport | null> {
  if (!moduleDir) return null;

  // 常规情况：单条远端命令按预算直接回传所有测试 XML，1 次往返完成
  const fastResult = await bridge.bash(buildXmlBatchScript(moduleDir, expectedDirs), { timeout: 30 });
  if (!fastResult.truncated && fastResult.exitCode !== null) {
    const fast = parseXmlBatchOutput(fastResult.output);
    if (fast.files.length > 0 && !fast.skipped) return parseJUnitReports(fast.files);
    if (fast.files.length === 0 && !fast.skipped) return null;
  }

  // 报告集很大超预算时回退到批量读取（最多 80 个文件）
  const dirs = expectedDirs.length > 0 ? expectedDirs.slice(0, 8) : ['test'];
  const quoted = dirs.map((dir) => shellQuote(`${moduleDir}/build/test-results/${dir}`)).join(' ');
  const listScript = `for d in ${quoted}; do [ -d "$d" ] && find "$d" -maxdepth 1 -type f -name '*.xml' -print; done 2>/dev/null || true`;
  const listed = await bridge.bash(listScript, { timeout: 25 });
  const allPaths = listed.output.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.endsWith('.xml')).slice(0, 80);
  if (allPaths.length === 0) return null;

  const contents = await readTextPathsBatched(bridge, allPaths);
  const files = allPaths
    .filter((path) => contents.has(path))
    .map((path) => ({ path, content: contents.get(path)! }));
  return files.length > 0 ? parseJUnitReports(files) : null;
}

export async function querySha256(bridge: HostBridge, filePath: string): Promise<string> {
  const result = await bridge.bash(`sha256sum ${shellQuote(filePath)} 2>&1 | head -n 1`, { timeout: 60 });
  return result.output.trim().split(/\s+/)[0] || '';
}
