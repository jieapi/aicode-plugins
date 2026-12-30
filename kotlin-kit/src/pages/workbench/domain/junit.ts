import { XMLParser } from 'fast-xml-parser';
import type { TestReport } from './types';

type XmlNode = Record<string, unknown>;

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function nodeText(node: unknown): string {
  if (node === undefined || node === null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (typeof node === 'object') return nodeText((node as XmlNode)['#text']);
  return '';
}

function attr(node: XmlNode, name: string): string {
  const value = node[`@_${name}`];
  return value === undefined || value === null ? '' : String(value);
}

function toCount(value: string): number {
  const parsed = Number(value || '0');
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function failureDetail(node: unknown): { message: string; location?: string } {
  const record = (node && typeof node === 'object' ? node : {}) as XmlNode;
  const messageAttr = attr(record, 'message');
  const body = nodeText(node);
  const firstBodyLine = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith('at '));
  const rawMessage = (messageAttr || firstBodyLine || '').split(/\r?\n/)[0].trim();
  const locationMatch = body.match(/([A-Za-z0-9_.-]+\.(?:kt|kts|java)):(\d+)/);
  return {
    message: rawMessage.slice(0, 220),
    location: locationMatch ? `${locationMatch[1]}:${locationMatch[2]}` : undefined
  };
}

const junitParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true
});

export function parseJUnitReports(files: Array<{ path: string; content: string }>): TestReport {
  const report: TestReport = { total: 0, passed: 0, failures: 0, errors: 0, skipped: 0, suites: 0, failed: [] };

  for (const file of files) {
    let parsed: XmlNode;
    try {
      parsed = junitParser.parse(file.content) as XmlNode;
    } catch {
      continue;
    }

    const suites: XmlNode[] = [];
    for (const item of asArray(parsed.testsuite as XmlNode | XmlNode[] | undefined)) {
      if (item && typeof item === 'object') suites.push(item);
    }
    for (const group of asArray(parsed.testsuites as XmlNode | XmlNode[] | undefined)) {
      if (!group || typeof group !== 'object') continue;
      for (const item of asArray(group.testsuite as XmlNode | XmlNode[] | undefined)) {
        if (item && typeof item === 'object') suites.push(item);
      }
    }

    for (const suite of suites) {
      report.suites += 1;
      report.total += toCount(attr(suite, 'tests'));
      report.failures += toCount(attr(suite, 'failures'));
      report.errors += toCount(attr(suite, 'errors'));
      report.skipped += toCount(attr(suite, 'skipped'));

      for (const rawCase of asArray(suite.testcase as XmlNode | XmlNode[] | undefined)) {
        if (!rawCase || typeof rawCase !== 'object') continue;
        const failures = [
          ...asArray(rawCase.failure as unknown).map(failureDetail),
          ...asArray(rawCase.error as unknown).map(failureDetail)
        ];
        if (failures.length === 0) continue;
        const classname = attr(rawCase, 'classname');
        const caseName = attr(rawCase, 'name') || '未命名测试';
        for (const detail of failures.slice(0, 3)) {
          report.failed.push({
            name: `${classname ? `${classname}.` : ''}${caseName}`,
            message: detail.message || detail.location || '断言失败',
            location: detail.location
          });
        }
      }
    }
  }

  report.passed = Math.max(report.total - report.failures - report.errors - report.skipped, 0);
  report.failed = report.failed.slice(0, 60);
  return report;
}
