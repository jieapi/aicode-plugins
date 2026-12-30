export function unescapePropertyValue(value: string): string {
  return value
    .replace(/\\t/g, '\t')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\([:= #\\])/g, '$1');
}

export function readProperty(content: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = content.match(new RegExp(`^\\s*${escaped}\\s*[=:]\\s*(.*)$`, 'm'));
  return match ? unescapePropertyValue(match[1].trim()) : '';
}

export function upsertProperty(content: string, key: string, value: string): string {
  const normalizedValue = value.replace(/\\/g, '/').replace(/:/g, '\\:');
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`^(\\s*)${escaped}\\s*[=:].*$`, 'm');
  if (regex.test(content)) return content.replace(regex, `$1${key}=${normalizedValue}`);
  const base = content.length === 0 || content.endsWith('\n') ? content : `${content}\n`;
  return `${base}${key}=${normalizedValue}\n`;
}
