const KOTLIN_KEYWORDS = new Set([
  'as', 'break', 'class', 'continue', 'do', 'else', 'false', 'for', 'fun', 'if', 'in', 'interface',
  'is', 'null', 'object', 'package', 'return', 'super', 'this', 'throw', 'true', 'try', 'typealias',
  'typeof', 'val', 'var', 'when', 'while', 'by', 'catch', 'constructor', 'delegate', 'dynamic', 'field',
  'file', 'finally', 'get', 'import', 'init', 'param', 'property', 'receiver', 'set', 'setparam', 'where',
  'actual', 'abstract', 'annotation', 'companion', 'const', 'crossinline', 'data', 'enum', 'expect',
  'external', 'final', 'infix', 'inline', 'inner', 'internal', 'lateinit', 'noinline', 'open', 'operator',
  'out', 'override', 'private', 'protected', 'public', 'reified', 'sealed', 'suspend', 'tailrec', 'vararg'
]);

export interface GradleSourceView {
  source: string;
  clean: string;
  mask: string;
}

export interface BlockRange {
  openBrace: number;
  closeBrace: number;
  bodyStart: number;
  bodyEnd: number;
}

export function isKotlinKeyword(value: string): boolean {
  return KOTLIN_KEYWORDS.has(value);
}

function blankRange(chars: string[], start: number, end: number): void {
  for (let i = start; i < end; i += 1) {
    if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
  }
}

export function createGradleSourceView(source: string): GradleSourceView {
  const cleanChars = source.split('');
  const maskChars = source.split('');
  const length = source.length;
  let i = 0;

  while (i < length) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === '/' && next === '/') {
      const start = i;
      while (i < length && source[i] !== '\n') i += 1;
      blankRange(cleanChars, start, i);
      blankRange(maskChars, start, i);
      continue;
    }

    if (ch === '/' && next === '*') {
      const start = i;
      let depth = 1;
      i += 2;
      while (i < length && depth > 0) {
        if (source[i] === '/' && source[i + 1] === '*') {
          depth += 1;
          i += 2;
        } else if (source[i] === '*' && source[i + 1] === '/') {
          depth -= 1;
          i += 2;
        } else {
          i += 1;
        }
      }
      blankRange(cleanChars, start, i);
      blankRange(maskChars, start, i);
      continue;
    }

    const isTripleDouble = ch === '"' && source.slice(i, i + 3) === '"""';
    const isTripleSingle = ch === "'" && source.slice(i, i + 3) === "'''";
    if (isTripleDouble || isTripleSingle) {
      const delimiter = isTripleDouble ? '"""' : "'''";
      const start = i;
      i += 3;
      while (i < length && source.slice(i, i + 3) !== delimiter) i += 1;
      if (i < length) i += 3;
      blankRange(maskChars, start, i);
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i += 1;
      while (i < length) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i += 1;
          break;
        }
        if (source[i] === '\n') break;
        i += 1;
      }
      blankRange(maskChars, start, Math.min(i, length));
      continue;
    }

    i += 1;
  }

  return { source, clean: cleanChars.join(''), mask: maskChars.join('') };
}

export function findMatchingPair(text: string, openIndex: number, openChar = '{', closeChar = '}'): number {
  if (text[openIndex] !== openChar) return -1;
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    if (text[i] === openChar) depth += 1;
    else if (text[i] === closeChar) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export function skipStatement(mask: string, start: number, limit: number): number {
  let parens = 0;
  let brackets = 0;
  for (let i = start; i < limit; i += 1) {
    const ch = mask[i];
    if (ch === '(') parens += 1;
    else if (ch === ')') parens = Math.max(0, parens - 1);
    else if (ch === '[') brackets += 1;
    else if (ch === ']') brackets = Math.max(0, brackets - 1);
    else if ((ch === '\n' || ch === ';') && parens === 0 && brackets === 0) return i + 1;
  }
  return limit;
}

export function findNamedBlockRange(
  view: GradleSourceView,
  blockName: string,
  rangeStart = 0,
  rangeEnd = view.source.length
): BlockRange | null {
  const escaped = blockName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`\\b${escaped}\\s*\\{`, 'g');
  regex.lastIndex = rangeStart;
  let best: BlockRange | null = null;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(view.mask)) !== null) {
    const openBrace = view.mask.indexOf('{', match.index);
    if (openBrace < 0 || openBrace >= rangeEnd) break;
    const closeBrace = findMatchingPair(view.mask, openBrace);
    if (closeBrace < 0 || closeBrace > rangeEnd) {
      regex.lastIndex = openBrace + 1;
      continue;
    }
    const candidate: BlockRange = { openBrace, closeBrace, bodyStart: openBrace + 1, bodyEnd: closeBrace };
    if (!best || candidate.closeBrace - candidate.openBrace > best.closeBrace - best.openBrace) best = candidate;
    regex.lastIndex = closeBrace + 1;
  }
  return best;
}

export function findAndroidBlock(view: GradleSourceView): BlockRange | null {
  return findNamedBlockRange(view, 'android');
}
