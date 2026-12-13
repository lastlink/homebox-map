// The "Map: <address>" line in a HomeBox description, so HomeBox's own page for a map, rack, shelf or bin links to
// it on the map. HomeBox shows descriptions as markdown with bare addresses made into links.
import type { Entity, HomeBoxClient } from './client.ts'

const MAP_LINE = /^Map: \S+$/m

/** The description with one "Map: <address>" line, replacing an earlier one; unchanged if it would be too long. */
export function withMapLink(description: string, link: string): string {
  const rest = description.replace(MAP_LINE, '').trimEnd()
  const out = rest ? `${rest}\n\nMap: ${link}` : `Map: ${link}`
  return out.length <= 1000 ? out : description
}

export function withoutMapLink(description: string): string {
  return description.replace(MAP_LINE, '').trimEnd()
}

/** Writes the link into an entity's description; returns false when it was already there. */
export async function linkEntity(
  api: Pick<HomeBoxClient, 'update'>,
  e: Entity,
  link: string,
): Promise<boolean> {
  const description = withMapLink(e.description, link)
  if (description === e.description) return false
  await api.update(e, e.fields, { description })
  return true
}
