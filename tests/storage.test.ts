import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BudgetError, ESTIMATE, reserveBudget } from '../src/pipeline/budget'
import { createProject, imagePath, listProjects, loadProject, readImage, saveImage, withProject } from '../src/core/storage'

let dir: string

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'panelsmith-'))
  process.env.DATA_DIR = dir
})

afterEach(async () => {
  delete process.env.DATA_DIR
  await fs.rm(dir, { recursive: true, force: true })
})

describe('storage', () => {
  it('round-trips a project', async () => {
    const p = await createProject({ title: 'A Cat Learns To Fly', topic: 'a cat learns to fly' })
    expect(p.id).toMatch(/^a-cat-learns-to-fly-[0-9a-f]{6}$/)
    expect(await loadProject(p.id)).toEqual(p)
    expect((await listProjects()).map((x) => x.id)).toEqual([p.id])
  })

  it('rejects bad project ids', async () => {
    for (const id of ['../x', 'A', '', 'a/b', 'x'.repeat(65)]) {
      await expect(loadProject(id)).rejects.toThrow('Invalid project id')
    }
  })

  it('rejects image refs that escape the images folder', async () => {
    const p = await createProject({ title: 't', topic: 't' })
    expect(() => imagePath(p.id, '../project.json')).toThrow('Invalid image reference')
    expect(() => imagePath(p.id, '..%2Fx.png')).toThrow('Invalid image reference')
  })

  it('persists 10 concurrent withProject updates', async () => {
    const p = await createProject({ title: 't', topic: 't' })
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        withProject(p.id, async (proj) => {
          await new Promise((r) => setTimeout(r, 5 - (i % 5)))
          proj.topic += `${i},`
        }),
      ),
    )
    const loaded = await loadProject(p.id)
    for (let i = 0; i < 10; i++) expect(loaded.topic).toContain(`${i},`)
  })

  it('does not save when the update throws, and the queue keeps working', async () => {
    const p = await createProject({ title: 't', topic: 'start' })
    await expect(
      withProject(p.id, (proj) => {
        proj.topic = 'changed'
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    expect((await loadProject(p.id)).topic).toBe('start')
    await withProject(p.id, (proj) => {
      proj.topic = 'ok'
    })
    expect((await loadProject(p.id)).topic).toBe('ok')
  })

  it('saves images with increasing numbers', async () => {
    const p = await createProject({ title: 't', topic: 't' })
    const a = await saveImage(p.id, 'panel-1', Buffer.from('a'))
    const b = await saveImage(p.id, 'panel-1', Buffer.from('b'))
    expect([a, b]).toEqual(['panel-1-1.png', 'panel-1-2.png'])
    expect((await readImage(p.id, b)).toString()).toBe('b')
  })

  it('keeps every image when saves run at once', async () => {
    const p = await createProject({ title: 't', topic: 't' })
    const refs = await Promise.all(Array.from({ length: 8 }, (_, i) => saveImage(p.id, 'panel-1', Buffer.from(String(i)))))
    expect(new Set(refs).size).toBe(8)
    const bytes = await Promise.all(refs.map(async (r) => (await readImage(p.id, r)).toString()))
    expect([...bytes].sort()).toEqual(['0', '1', '2', '3', '4', '5', '6', '7'])
  })

  it('waits for a lock held by another process, and breaks a stale one', async () => {
    const p = await createProject({ title: 'Lock', topic: 't' })
    const lock = path.join(dir, p.id, '.lock')
    await fs.mkdir(lock)
    let done = false
    const write = withProject(p.id, (x) => {
      x.title = 'After'
    }).then(() => (done = true))
    await new Promise((r) => setTimeout(r, 80))
    expect(done).toBe(false)
    await fs.rm(lock, { recursive: true })
    await write
    expect((await loadProject(p.id)).title).toBe('After')

    await fs.mkdir(lock)
    const old = new Date(Date.now() - 60_000)
    await fs.utimes(lock, old, old)
    await withProject(p.id, (x) => {
      x.title = 'Stale lock broken'
    })
    expect((await loadProject(p.id)).title).toBe('Stale lock broken')
    await expect(fs.stat(lock)).rejects.toThrow()
  })
})

describe('budget across processes', () => {
  it('counts a reservation another process left on disk, and frees it on release', async () => {
    const p = await createProject({ title: 'Budget', topic: 't', budgetUsd: 0.05 })
    // gemini-2.5-flash-image: about $0.039 per image with the estimate's input tokens.
    const elsewhere = [{ id: 'other', usd: 0.039, at: Date.now() }]
    await fs.writeFile(path.join(dir, p.id, 'reserved.json'), JSON.stringify(elsewhere))
    await expect(reserveBudget(p.id, 'gemini-2.5-flash-image', ESTIMATE.image)).rejects.toBeInstanceOf(BudgetError)

    // An entry from a process that died long ago no longer counts.
    elsewhere[0]!.at = Date.now() - 2 * 60 * 60_000
    await fs.writeFile(path.join(dir, p.id, 'reserved.json'), JSON.stringify(elsewhere))
    const release = await reserveBudget(p.id, 'gemini-2.5-flash-image', ESTIMATE.image)
    await expect(reserveBudget(p.id, 'gemini-2.5-flash-image', ESTIMATE.image)).rejects.toBeInstanceOf(BudgetError)
    await release()
    await expect(fs.stat(path.join(dir, p.id, 'reserved.json'))).rejects.toThrow()
  })
})
