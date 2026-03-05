export function slugify(text: string, maxLength = 50): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

  if (slug.length <= maxLength) return slug

  // Truncate at word boundary
  const truncated = slug.slice(0, maxLength)
  const lastHyphen = truncated.lastIndexOf('-')
  return lastHyphen > 0 ? truncated.slice(0, lastHyphen) : truncated
}

export function generateBranchName(
  source: 'notion' | 'github' | 'coderabbit',
  id: string,
  title?: string,
): string {
  const prefixMap: Record<string, string> = {
    notion: 'ticket',
    github: 'issue',
    coderabbit: 'coderabbit',
  }

  const prefix = prefixMap[source]
  const slug = title ? slugify(title) : 'pending'

  return `${prefix}/${id}-${slug}`
}
