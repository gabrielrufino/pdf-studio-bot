export function formatString(template: string, replacements: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key) => (key in replacements
    ? replacements[key]
    : match))
}

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>]/g, char => HTML_ESCAPE_MAP[char] as string)
}
