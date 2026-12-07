'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { pool, remainingSteps } from '../../pipeline/steps'
import { ApiError, api, usd } from './api'
import type { Picks, ProjectView } from './api'
import { PanelCard } from './PanelCard'

interface Progress {
  label: string
  done: number
  total: number
}

export function Editor({ id }: { id: string }) {
  const [view, setView] = useState<ProjectView | null>(null)
  const [svg, setSvg] = useState('')
  const [progress, setProgress] = useState<Progress | null>(null)
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const picks = useRef<Picks>({})
  const panelCount = useRef(5)
  const pageCount = useRef(1)
  const [pageIx, setPageIx] = useState(0)
  const running = useRef(false)
  const base = `/api/projects/${id}`

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : 'Something went wrong.')
  /** Another request is already drawing this image (a second tab, or a click before a reload): leave it to that one. */
  const skipBusy = async (call: () => Promise<void>) => {
    try {
      await call()
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'already-drawing')) throw e
    }
  }
  const imageUrl = (ref: string) => `${base}/images/${ref}`

  const refresh = useCallback(async () => {
    const v = await api<ProjectView>(`/api/projects/${id}`)
    setView(v)
    return v
  }, [id])

  /**
   * Script, then sheets, then panels. Skips what is already done, so it also resumes a stopped run.
   * A multi-page comic goes round once per page: plan or write the next page, then draw it.
   */
  const generate = useCallback(async () => {
    if (running.current) return
    running.current = true
    setError(null)
    try {
      let v = await refresh()
      for (;;) {
        if (remainingSteps(v.project).script) {
          const { outline, pages } = v.project
          const label = outline
            ? `Writing page ${pages.length + 1} of ${outline.length}`
            : pageCount.current > 1
              ? 'Planning the story'
              : 'Writing the script'
          setProgress({ label, done: 0, total: 1 })
          v = await api<ProjectView>(`${base}/script`, {
            body: { ...picks.current, panelCount: panelCount.current, pageCount: pageCount.current },
          })
          setView(v)
          // The outline alone has nothing to draw yet: go straight on to page 1.
          if (v.project.pages.length === 0) continue
          setPageIx(v.project.pages.length - 1)
        }
        const sheets = remainingSteps(v.project).sheets
        let done = 0
        await pool(sheets, 2, async (cid) => {
          setProgress({ label: 'Drawing character sheets', done, total: sheets.length })
          await skipBusy(async () => setView(await api<ProjectView>(`${base}/characters/${cid}/sheet`, { body: picks.current })))
          setProgress({ label: 'Drawing character sheets', done: ++done, total: sheets.length })
        })
        const panels = remainingSteps((await refresh()).project).panels
        done = 0
        // Each call draws the panel, finds the heads, and redraws it if a character came out twice.
        await pool(panels, 2, async (pid) => {
          setProgress({ label: 'Drawing panels', done, total: panels.length })
          await skipBusy(async () => setView(await api<ProjectView>(`${base}/panels/${pid}/render`, { body: picks.current })))
          setProgress({ label: 'Drawing panels', done: ++done, total: panels.length })
        })
        // Panels drawn before checks existed, or whose check failed: one at a time, it is a text-model call.
        const unchecked = (await refresh()).project.pages
          .flatMap((pg) => pg.panels)
          .filter((p) => p.image && !p.check && p.characterIds.length > 0)
          .map((p) => p.id)
        done = 0
        for (const pid of unchecked) {
          setProgress({ label: 'Checking panels', done, total: unchecked.length })
          await skipBusy(async () => setView(await api<ProjectView>(`${base}/panels/${pid}/check`, { body: picks.current })))
          done++
        }
        v = await refresh()
        if (!remainingSteps(v.project).script) break
      }
    } catch (e) {
      fail(e)
    } finally {
      running.current = false
      setProgress(null)
      refresh().catch(fail)
    }
  }, [base, refresh])

  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    picks.current = { llm: q.get('llm') ?? undefined, image: q.get('image') ?? undefined }
    panelCount.current = Number(q.get('panels')) || 5
    pageCount.current = Number(q.get('pages')) || 1
    refresh().then(
      (v) => {
        // A reopened project keeps the models it was made with.
        const saved = v.project.providers
        picks.current = { llm: picks.current.llm ?? saved?.llm, image: picks.current.image ?? saved?.image }
        if (q.get('auto') === '1') {
          window.history.replaceState(null, '', `/projects/${id}`)
          void generate()
        }
      },
      fail,
    )
  }, [id, refresh, generate])

  const page = view?.project.pages[pageIx] ?? view?.project.pages[0]
  const shown = page ? (view?.project.pages.indexOf(page) ?? 0) : 0
  const previewKey = page ? [shown, page.templateId, ...page.panels.flatMap((p) => [p.image, ...p.bubbles.map((b) => b.text)])].join('|') : ''
  useEffect(() => {
    if (!previewKey) return
    let stale = false
    fetch(`${base}/pages/${shown}/svg`)
      .then((r) => (r.ok ? r.text() : ''))
      .then((t) => !stale && setSvg(t), () => undefined)
    return () => {
      stale = true
    }
  }, [base, previewKey, shown])

  async function panelCall(pid: string, fn: () => Promise<ProjectView>) {
    setBusy((s) => new Set(s).add(pid))
    setError(null)
    try {
      setView(await fn())
    } catch (e) {
      fail(e)
      refresh().catch(() => undefined)
    } finally {
      setBusy((s) => {
        const n = new Set(s)
        n.delete(pid)
        return n
      })
    }
  }

  if (!view) return <p className="muted">{error ?? 'Loading...'}</p>
  const { project, cost } = view
  const remaining = remainingSteps(project)
  const complete = !remaining.script && remaining.sheets.length === 0 && remaining.panels.length === 0
  const ready = (pg: (typeof project.pages)[number]) => pg.panels.length > 0 && pg.panels.every((p) => p.image)
  const plannedPages = project.outline?.length ?? project.pages.length

  return (
    <div>
      <div className="bar">
        <div>
          <h1>{project.title}</h1>
          <p className="muted">{project.topic}</p>
        </div>
        <div className="bar-right">
          <span className="cost" title="List price. A free tier may apply.">
            Cost so far: {usd(cost.usd)}
            {cost.unknown > 0 && ` + ${cost.unknown} unknown`}
          </span>
          {page && ready(page) && (
            <a className={complete && plannedPages <= 1 ? 'button' : 'button secondary'} href={`${base}/export?page=${shown}`} download>
              Export PNG{plannedPages > 1 && ` (page ${shown + 1})`}
            </a>
          )}
          {plannedPages > 1 && project.pages.some(ready) && (
            <a className={complete ? 'button' : 'button secondary'} href={`${base}/export?format=pdf`} download>
              Download PDF
            </a>
          )}
          {!complete && (
            <button type="button" onClick={() => void generate()} disabled={!!progress || busy.size > 0}>
              {project.pages.length === 0 && !project.outline ? 'Generate' : 'Continue generating'}
            </button>
          )}
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      {progress && (
        <div className="progress">
          <span>
            {progress.label}
            {progress.total > 1 && ` (${progress.done} of ${progress.total})`}
          </span>
          <progress value={progress.done} max={progress.total} />
        </div>
      )}

      {plannedPages > 1 && (
        <nav className="page-tabs" aria-label="Pages">
          {Array.from({ length: plannedPages }, (_, i) => {
            const pg = project.pages[i]
            return (
              <button
                type="button"
                key={i}
                className={i === shown ? 'active' : pg && ready(pg) ? '' : 'pending'}
                aria-current={i === shown ? 'page' : undefined}
                disabled={!pg}
                title={project.outline?.[i]}
                onClick={() => setPageIx(i)}
              >
                {i + 1}
              </button>
            )
          })}
        </nav>
      )}

      <div className="editor">
        <div className="preview card">
          {svg ? <div dangerouslySetInnerHTML={{ __html: svg }} /> : <p className="muted">The page preview appears once the script is written.</p>}
        </div>
        <div className="side">
          {project.characters.length > 0 && (
            <section className="card">
              <h2>Characters</h2>
              {project.characters.map((c) => (
                <div className="char" key={c.id}>
                  <div className="thumb small">{c.sheet ? <img src={imageUrl(c.sheet)} alt={`${c.name} sheet`} /> : <span className="muted">no sheet</span>}</div>
                  <div>
                    <strong>{c.name}</strong> <span className="muted">{c.role}</span>
                    <div>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy.has(c.id) || !!progress}
                        onClick={() => panelCall(c.id, () => api<ProjectView>(`${base}/characters/${c.id}/sheet`, { body: picks.current }))}
                      >
                        {c.sheet ? 'Redraw sheet' : 'Draw sheet'}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </section>
          )}
          {page?.panels.map((p, i) => (
            <PanelCard
              key={p.id}
              panel={p}
              index={i}
              busy={busy.has(p.id) || !!progress}
              imageUrl={imageUrl}
              onRegenerate={() => panelCall(p.id, () => api<ProjectView>(`${base}/panels/${p.id}/render`, { body: picks.current }))}
              onRevert={() => panelCall(p.id, () => api<ProjectView>(`${base}/panels/${p.id}/revert`, { body: { llm: picks.current.llm } }))}
              onSave={(edit) => panelCall(p.id, () => api<ProjectView>(`${base}/panels/${p.id}`, { method: 'PATCH', body: edit }))}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
