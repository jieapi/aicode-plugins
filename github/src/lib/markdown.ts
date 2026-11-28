type Renderer = (value: string) => string;

function fallback(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
}

/**
 * 宿主 AicodeUI.renderMarkdown 是简版实现，不识别 `>` 引用块。
 * 这里先按引用/代码块切段：引用段单独包 <blockquote>，其余交给宿主渲染器。
 */
export function renderMarkdown(text: string): string {
  const bridge = (window as unknown as { AicodeUI?: { renderMarkdown?: Renderer } }).AicodeUI?.renderMarkdown;
  const renderer: Renderer = bridge ? (value: string) => bridge(value) : fallback;
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const parts: string[] = [];
  let block: string[] = [];
  let quote: string[] = [];
  let inCode = false;

  const flushBlock = (): void => {
    if (!block.length) return;
    parts.push(renderer(block.join('\n')));
    block = [];
  };

  const flushQuote = (): void => {
    if (!quote.length) return;
    parts.push(`<blockquote>${renderer(quote.join('\n'))}</blockquote>`);
    quote = [];
  };

  for (const line of lines) {
    if (/^```/.test(line)) {
      inCode = !inCode;
      flushQuote();
      block.push(line);
      continue;
    }
    if (inCode) {
      block.push(line);
      continue;
    }
    const quoted = /^>\s?(.*)$/.exec(line);
    if (quoted) {
      flushBlock();
      quote.push(quoted[1]);
      continue;
    }
    flushQuote();
    block.push(line);
  }
  flushQuote();
  flushBlock();
  return parts.join('');
}
