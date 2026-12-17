/** Extensions ouvertes dans le Bloc-notes. */
const TEXT = new Set(['txt', 'md', 'markdown', 'json', 'csv', 'tsv', 'log', 'xml', 'yml', 'yaml', 'ini', 'cfg', 'conf', 'toml', 'env',
  'html', 'htm', 'css', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'py', 'rs', 'go', 'c', 'h', 'cpp', 'hpp', 'java', 'kt', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'sql', 'svg', 'srt', 'tex']);
export const isTextName = (n: string): boolean => {
  const i = n.lastIndexOf('.');
  return i < 0 || TEXT.has(n.slice(i + 1).toLowerCase());
};
