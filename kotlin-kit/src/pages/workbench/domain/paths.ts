export function joinPath(...parts: string[]): string {
  const joined = parts.filter((part) => part.length > 0).join('/');
  if (!joined) return '';
  const absolute = joined.startsWith('/');
  const segments = joined.split('/');
  const output: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (output.length > 0 && output[output.length - 1] !== '..') {
        output.pop();
      } else if (!absolute) {
        output.push('..');
      }
      continue;
    }
    output.push(segment);
  }
  const result = `${absolute ? '/' : ''}${output.join('/')}`;
  return result || (absolute ? '/' : '.');
}

export function basename(path: string): string {
  const clean = path.replace(/\/+$/, '');
  const index = clean.lastIndexOf('/');
  return index >= 0 ? clean.slice(index + 1) : clean;
}

export function dirname(path: string): string {
  const clean = path.replace(/\/+$/, '');
  const index = clean.lastIndexOf('/');
  if (index < 0) return '.';
  if (index === 0) return '/';
  return clean.slice(0, index);
}

export function isSameOrChild(parent: string, candidate: string): boolean {
  const p = parent.replace(/\/+$/, '');
  const c = candidate.replace(/\/+$/, '');
  return c === p || c.startsWith(`${p}/`);
}

export function relativeTo(root: string, target: string): string {
  const r = root.replace(/\/+$/, '');
  const t = target.replace(/\/+$/, '');
  if (t === r) return '';
  if (t.startsWith(`${r}/`)) return t.slice(r.length + 1);
  return target;
}
