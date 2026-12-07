import { randomBytes } from 'node:crypto'

/** Lowercase slug that satisfies the project id rule. May be empty. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '')
}

/** Short random id for characters, pages, panels and bubbles, e.g. "panel-3fa9c1". */
export function newId(prefix: string): string {
  return `${prefix}-${randomBytes(3).toString('hex')}`
}

/** Project id from a title: slug plus a random suffix, so two comics can share a title. */
export function newProjectId(title: string): string {
  return `${slugify(title) || 'comic'}-${randomBytes(3).toString('hex')}`
}
