// Substitute once. Task titles can themselves contain a placeholder or a $ sequence.
export function interpolate(text, value) {
  if (value == null) return text
  const params = typeof value === 'object' ? value : { n:value }
  return text.replace(/\{(\w+)\}/g, (placeholder, key) =>
    Object.hasOwn(params, key) ? String(params[key]) : placeholder)
}
