import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { getDataDir } from '../config'
import { newProjectId } from './ids'
import { IMAGE_REF_RE, PROJECT_ID_RE, projectSchema } from './schema'
import { SCHEMA_VERSION } from './types'
import type { ImageRef, Project } from './types'

export function assertProjectId(id: string): void {
  if (!PROJECT_ID_RE.test(id)) throw new Error(`Invalid project id: ${JSON.stringify(id)}`)
}

export function assertImageRef(ref: string): void {
  if (!IMAGE_REF_RE.test(ref)) throw new Error(`Invalid image reference: ${JSON.stringify(ref)}`)
}

export function projectDir(id: string): string {
  assertProjectId(id)
  return path.join(getDataDir(), id)
}

async function writeAtomic(file: string, data: string | Buffer): Promise<void> {
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`
  await fs.writeFile(tmp, data)
  await fs.rename(tmp, file)
}

export function defaultProject(init: { title: string; topic: string } & Partial<Project>): Project {
  return {
    id: newProjectId(init.title),
    createdAt: new Date().toISOString(),
    schemaVersion: SCHEMA_VERSION,
    style: { presetId: 'manga-bw', extra: '' },
    format: 'page',
    readingDirection: 'ltr',
    letteringCase: 'upper',
    showFooter: true,
    budgetUsd: null,
    characters: [],
    pages: [],
    ledger: [],
    ...init,
  }
}

export async function saveProject(project: Project): Promise<void> {
  const parsed = projectSchema.parse(project)
  const dir = projectDir(parsed.id)
  await fs.mkdir(path.join(dir, 'images'), { recursive: true })
  await fs.mkdir(path.join(dir, 'exports'), { recursive: true })
  await writeAtomic(path.join(dir, 'project.json'), JSON.stringify(parsed, null, 2))
}

/** Creates and saves a new project. */
export async function createProject(init: { title: string; topic: string } & Partial<Project>): Promise<Project> {
  const project = defaultProject(init)
  await saveProject(project)
  return project
}

export async function loadProject(id: string): Promise<Project> {
  const raw = await fs.readFile(path.join(projectDir(id), 'project.json'), 'utf8')
  return projectSchema.parse(JSON.parse(raw))
}

export async function listProjects(): Promise<Project[]> {
  let names: string[]
  try {
    names = await fs.readdir(getDataDir())
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw e
  }
  const projects: Project[] = []
  for (const name of names) {
    if (!PROJECT_ID_RE.test(name)) continue
    try {
      projects.push(await loadProject(name))
    } catch {
      // Not a project folder, or unreadable: skip it.
    }
  }
  return projects.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

const queues = new Map<string, Promise<unknown>>()

/** A lock older than this is left over from a crashed process. Held only for short reads and writes. */
const STALE_LOCK_MS = 30_000

/**
 * Holds `<project>/.lock` (a directory, so creating it is atomic) while `fn` runs. Other processes
 * using the same data folder, such as the CLI next to the web server, wait for it.
 */
async function withFileLock<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const lock = path.join(dir, '.lock')
  for (let wait = 5; ; wait = Math.min(wait * 2, 100)) {
    try {
      await fs.mkdir(lock)
      break
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      if (code === 'ENOENT') return fn() // no project folder: fn fails with the real error
      if (code !== 'EEXIST') throw e
      const age = await fs.stat(lock).then((st) => Date.now() - st.mtimeMs, () => 0)
      if (age > STALE_LOCK_MS) await fs.rm(lock, { recursive: true, force: true })
      else await new Promise((r) => setTimeout(r, wait))
    }
  }
  try {
    return await fn()
  } finally {
    await fs.rm(lock, { recursive: true, force: true })
  }
}

/**
 * Runs `fn` alone for this project: one at a time in this process, and under a lock file against
 * other processes. For state kept next to project.json; withProject builds on it.
 */
export function withProjectLock<T>(id: string, fn: () => T | Promise<T>): Promise<T> {
  const dir = projectDir(id)
  const run = () => withFileLock(dir, async () => fn())
  const prev = queues.get(id) ?? Promise.resolve()
  const next = prev.then(run, run)
  const tail = next.catch(() => undefined)
  queues.set(id, tail)
  void tail.then(() => {
    if (queues.get(id) === tail) queues.delete(id)
  })
  return next
}

/**
 * Serialised read-modify-write. `fn` mutates the loaded project in place; the
 * result is saved after it returns. If `fn` throws, nothing is saved.
 * Every write to an existing project must go through here.
 */
export function withProject<T>(id: string, fn: (project: Project) => T | Promise<T>): Promise<T> {
  return withProjectLock(id, async () => {
    const project = await loadProject(id)
    const result = await fn(project)
    await saveProject(project)
    return result
  })
}

/**
 * Writes a PNG as `<targetId>-<n>.png` with the next free n. Never replaces an existing file:
 * the bytes go to a temp file, which is then hard-linked to the final name (EEXIST means another
 * write took that n, so try the next). Does not touch project.json; callers record the ref under withProject.
 */
export async function saveImage(projectId: string, targetId: string, png: Buffer): Promise<ImageRef> {
  const dir = path.join(projectDir(projectId), 'images')
  await fs.mkdir(dir, { recursive: true })
  const prefix = `${targetId}-`
  const used = (await fs.readdir(dir))
    .filter((f) => f.startsWith(prefix) && f.endsWith('.png'))
    .map((f) => Number(f.slice(prefix.length, -4)))
    .filter(Number.isInteger)
  const tmp = path.join(dir, `.${randomBytes(6).toString('hex')}.tmp`)
  await fs.writeFile(tmp, png)
  try {
    for (let n = Math.max(0, ...used) + 1; ; n++) {
      const ref = `${targetId}-${n}.png`
      assertImageRef(ref)
      try {
        await fs.link(tmp, path.join(dir, ref))
        return ref
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      }
    }
  } finally {
    await fs.rm(tmp, { force: true })
  }
}

/** Resolves an image inside the project's images folder only. */
export function imagePath(projectId: string, ref: ImageRef): string {
  assertImageRef(ref)
  return path.join(projectDir(projectId), 'images', ref)
}

export async function readImage(projectId: string, ref: ImageRef): Promise<Buffer> {
  return fs.readFile(imagePath(projectId, ref))
}
