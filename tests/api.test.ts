import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GET as health } from '../src/app/api/health/route'
import { GET as providers } from '../src/app/api/providers/route'
import { GET as listProjects, POST as createProject } from '../src/app/api/projects/route'
import { GET as getProject } from '../src/app/api/projects/[id]/route'
import { POST as runScript } from '../src/app/api/projects/[id]/script/route'
import { POST as drawSheet } from '../src/app/api/projects/[id]/characters/[cid]/sheet/route'
import { PATCH as patchPanel } from '../src/app/api/projects/[id]/panels/[pid]/route'
import { POST as renderPanel } from '../src/app/api/projects/[id]/panels/[pid]/render/route'
import { POST as revertPanel } from '../src/app/api/projects/[id]/panels/[pid]/revert/route'
import { GET as getImage } from '../src/app/api/projects/[id]/images/[file]/route'
import { GET as getSvg } from '../src/app/api/projects/[id]/pages/[n]/svg/route'
import { GET as exportPage } from '../src/app/api/projects/[id]/export/route'
import { POST as checkRoute } from '../src/app/api/projects/[id]/panels/[pid]/check/route'
import { GET as exportAll } from '../src/app/api/export/route'
import { PDFDocument } from 'pdf-lib'
import { withProject } from '../src/core/storage'
import type { Project } from '../src/core/types'
import { ProviderError } from '../src/providers/retry'
import { toErrorResponse } from '../src/server/http'

let dir: string

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'panelsmith-api-'))
  process.env.DATA_DIR = dir
})
afterEach(async () => {
  delete process.env.DATA_DIR
  await fs.rm(dir, { recursive: true, force: true })
})

const req = (body?: unknown, method = 'POST') =>
  new Request('http://127.0.0.1:3000/x', {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const params = <T extends object>(p: T) => ({ params: Promise.resolve(p) })

async function body<T = any>(res: Response): Promise<T> {
  return (await res.json()) as T
}

/** Creates a project and runs the script and every sheet, as the browser does. */
async function scripted(): Promise<Project> {
  const created = await createProject(req({ topic: 'a cat learns to fly' }))
  expect(created.status).toBe(201)
  const id = (await body<{ project: Project }>(created)).project.id
  const res = await runScript(req({ panelCount: 5 }), params({ id }))
  expect(res.status).toBe(200)
  let { project } = await body<{ project: Project }>(res)
  for (const c of project.characters) {
    const s = await drawSheet(req({}), params({ id, cid: c.id }))
    expect(s.status).toBe(200)
    project = (await body<{ project: Project }>(s)).project
  }
  return project
}

describe('api routes', () => {
  it('health responds', async () => {
    expect(await body(health())).toEqual({ ok: true })
  })

  it('provider settings return booleans only, never key values', async () => {
    process.env.GEMINI_API_KEY = 'AIzaSyFAKE-secret-value-123456'
    try {
      const res = await providers(new Request('http://127.0.0.1:3000/api/providers?panels=5'))
      const text = await res.text()
      expect(text).not.toContain('AIzaSyFAKE')
      const data = JSON.parse(text)
      expect(data.keys.GEMINI_API_KEY).toBe(true)
      expect(data.keys.ANTHROPIC_API_KEY).toBe(false)
      expect(Object.values(data.keys).every((v) => typeof v === 'boolean')).toBe(true)
      expect(data.fake).toBe(true)
      expect(data.estimate.calls).toBe(1 + 2 + 5)
    } finally {
      delete process.env.GEMINI_API_KEY
    }
  })

  it('runs script, sheets and panels, and regenerating keeps history (M7)', async () => {
    const project = await scripted()
    const id = project.id
    expect(project.pages).toHaveLength(1)
    expect(project.pages[0]!.templateId).not.toBe('unassigned')
    expect(project.characters.every((c) => c.sheet)).toBe(true)

    const pid = project.pages[0]!.panels[0]!.id
    await renderPanel(req({}), params({ id, pid }))
    const second = await renderPanel(req({}), params({ id, pid }))
    const panel = (await body<{ project: Project }>(second)).project.pages[0]!.panels[0]!
    expect(panel.imageHistory).toHaveLength(2)
    expect(panel.image).toBe(panel.imageHistory[1])

    const reverted = await revertPanel(req({}), params({ id, pid }))
    const back = (await body<{ project: Project }>(reverted)).project.pages[0]!.panels[0]!
    expect(back.image).toBe(panel.imageHistory[0])
    expect(back.imageHistory).toHaveLength(2)

    const nothing = await revertPanel(req({}), params({ id, pid }))
    expect(nothing.status).toBe(400)
  })

  it('records cost and reports it with the project', async () => {
    const { id } = await scripted()
    const data = await body<{ cost: { usd: number; unknown: number } }>(await getProject(req(undefined, 'GET'), params({ id })))
    expect(data.cost).toEqual({ usd: 0, unknown: 0 })
    const list = await body<{ projects: { id: string }[] }>(await listProjects())
    expect(list.projects.map((p) => p.id)).toContain(id)
  })

  it('edits description and bubble text', async () => {
    const project = await scripted()
    const panel = project.pages[0]!.panels.find((p) => p.bubbles.length > 0)!
    const res = await patchPanel(
      req({ description: 'New description', bubbles: [{ id: panel.bubbles[0]!.id, text: 'Edited line' }] }, 'PATCH'),
      params({ id: project.id, pid: panel.id }),
    )
    expect(res.status).toBe(200)
    const saved = (await body<{ project: Project }>(res)).project.pages[0]!.panels.find((p) => p.id === panel.id)!
    expect(saved.description).toBe('New description')
    expect(saved.bubbles[0]!.text).toBe('Edited line')

    const tooLong = await patchPanel(
      req({ bubbles: [{ id: panel.bubbles[0]!.id, text: 'x'.repeat(141) }] }, 'PATCH'),
      params({ id: project.id, pid: panel.id }),
    )
    expect(tooLong.status).toBe(400)
    const unknown = await patchPanel(req({ bubbles: [{ id: 'nope', text: 'hi' }] }, 'PATCH'), params({ id: project.id, pid: panel.id }))
    expect(unknown.status).toBe(404)
  })

  it('serves the live SVG preview and a PNG export', async () => {
    const project = await scripted()
    const id = project.id
    for (const p of project.pages[0]!.panels) await renderPanel(req({}), params({ id, pid: p.id }))

    const svg = await (await getSvg(req(undefined, 'GET'), params({ id, n: '0' }))).text()
    expect(svg).toContain('<svg')
    expect((svg.match(/<image /g) ?? []).length).toBe(5)
    expect(svg).toContain(`/api/projects/${id}/images/`)

    const res = await exportPage(new Request('http://127.0.0.1:3000/x?page=0'), params({ id }))
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('content-disposition')).toContain('attachment')
    const png = Buffer.from(await res.arrayBuffer())
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    expect(png.readUInt32BE(16)).toBe(2000)

    expect((await getSvg(req(undefined, 'GET'), params({ id, n: '7' }))).status).toBe(404)
  })

  it('remembers the models a project was made with', async () => {
    const project = await scripted()
    expect(project.providers).toEqual({ llm: 'fake', image: 'fake' })
  })

  it('compiles every finished comic into one PDF, and says when none is finished', async () => {
    expect((await exportAll()).status).toBe(409)
    for (let i = 0; i < 2; i++) {
      const project = await scripted()
      for (const p of project.pages[0]!.panels) await renderPanel(req({}), params({ id: project.id, pid: p.id }))
    }
    await scripted() // not drawn: left out
    const res = await exportAll()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('x-panelsmith-skipped')).toBe('1')
    const pdf = await PDFDocument.load(new Uint8Array(await res.arrayBuffer()))
    expect(pdf.getPageCount()).toBe(2)
  }, 30_000)

  it('drops a check found on another picture when reverting, and the check route answers', async () => {
    const project = await scripted()
    const id = project.id
    const pid = project.pages[0]!.panels[0]!.id
    await renderPanel(req({}), params({ id, pid }))
    await renderPanel(req({}), params({ id, pid }))
    await withProject(id, (p) => {
      p.pages[0]!.panels[0]!.check = { ok: true, issues: [], textDetected: false, heads: [] }
    })
    const back = (await body<{ project: Project }>(await revertPanel(req({}), params({ id, pid })))).project.pages[0]!.panels[0]!
    // The fake text model cannot check, so the stale check is gone and nothing replaces it.
    expect(back.check).toBeNull()
    expect((await checkRoute(req({}), params({ id, pid }))).status).toBe(200)
  })

  it('refuses to export before every panel is drawn', async () => {
    const { id } = await scripted()
    const res = await exportPage(new Request('http://127.0.0.1:3000/x?page=0'), params({ id }))
    expect(res.status).toBe(409)
  })

  it('serves project images and rejects path traversal with 400', async () => {
    const project = await scripted()
    const ref = project.characters[0]!.sheet!
    const ok = await getImage(req(undefined, 'GET'), params({ id: project.id, file: ref }))
    expect(ok.status).toBe(200)
    expect(ok.headers.get('content-type')).toBe('image/png')

    const bad = await getImage(req(undefined, 'GET'), params({ id: project.id, file: decodeURIComponent('..%2F..%2Fetc%2Fpasswd') }))
    expect(bad.status).toBe(400)
    const badId = await getImage(req(undefined, 'GET'), params({ id: '../x', file: ref }))
    expect(badId.status).toBe(400)
    const missing = await getImage(req(undefined, 'GET'), params({ id: project.id, file: 'nope-1.png' }))
    expect(missing.status).toBe(404)
  })

  it('validates input with zod', async () => {
    expect((await createProject(req({ topic: '' }))).status).toBe(400)
    expect((await createProject(req({ topic: 'ok', presetId: 'in-the-style-of-x' }))).status).toBe(400)
    const { project } = await body<{ project: Project }>(await createProject(req({ topic: 'ok' })))
    expect((await runScript(req({ panelCount: 9 }), params({ id: project.id }))).status).toBe(400)
    expect((await runScript(new Request('http://x/', { method: 'POST', body: '{nope' }), params({ id: project.id }))).status).toBe(400)
    expect((await getProject(req(undefined, 'GET'), params({ id: 'missing-one' }))).status).toBe(404)
  })

  it('shows a friendly message for a missing key', async () => {
    const { project } = await body<{ project: Project }>(await createProject(req({ topic: 'ok' })))
    delete process.env.PROVIDERS
    const res = await runScript(req({ llm: 'anthropic' }), params({ id: project.id }))
    expect(res.status).toBe(401)
    const err = (await body<{ error: { code: string; message: string } }>(res)).error
    expect(err.code).toBe('provider-auth')
    expect(err.message).toMatch(/No API key for anthropic/)
  })
})

describe('provider errors map to friendly messages', () => {
  const cases: [ConstructorParameters<typeof ProviderError>, number, RegExp][] = [
    [['auth', 'gemini', 'gemini: key rejected', 403], 401, /rejected the API key/],
    [['quota', 'openai-image', 'x', 402], 402, /out of quota/],
    [['rate-limit', 'gemini', 'x', 429], 429, /rate limiting/],
    [['safety-block', 'gemini-image', 'x', 400], 422, /blocked this request/],
  ]
  it.each(cases)('%j', async (args, status, message) => {
    const res = toErrorResponse(new ProviderError(...args))
    expect(res.status).toBe(status)
    expect((await body<{ error: { message: string } }>(res)).error.message).toMatch(message)
  })
})
