'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { STYLE_PRESETS } from '../../pipeline/styles'
import { ApiError, api, download, usd } from './api'
import type { ProjectView } from './api'
import { ProviderSettings, useProviders } from './ProviderSettings'

interface Summary {
  id: string
  title: string
  topic: string
  createdAt: string
}

export function Home() {
  const router = useRouter()
  const [topic, setTopic] = useState('')
  const [preset, setPreset] = useState('manga-bw')
  const [panels, setPanels] = useState(5)
  const [pages, setPages] = useState(1)
  const [llm, setLlm] = useState('')
  const [image, setImage] = useState('')
  const [footer, setFooter] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [recent, setRecent] = useState<Summary[]>([])
  const [compiling, setCompiling] = useState(false)
  const [compileError, setCompileError] = useState<string | null>(null)
  const info = useProviders({ llm, image }, panels, pages)

  useEffect(() => {
    api<{ projects: Summary[] }>('/api/projects').then((r) => setRecent(r.projects), () => undefined)
  }, [])

  async function compileAll() {
    setCompiling(true)
    setCompileError(null)
    try {
      await download('/api/export', 'panelsmith-comics.pdf')
    } catch (err) {
      setCompileError(err instanceof ApiError ? err.message : 'Something went wrong.')
    } finally {
      setCompiling(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const { project } = await api<ProjectView>('/api/projects', { body: { topic, presetId: preset, showFooter: footer } })
      const q = new URLSearchParams({ panels: String(panels), pages: String(pages), auto: '1' })
      if (llm) q.set('llm', llm)
      if (image) q.set('image', image)
      router.push(`/projects/${project.id}?${q}`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.')
      setBusy(false)
    }
  }

  return (
    <div className="grid">
      <form className="card" onSubmit={submit}>
        <h2>New comic</h2>
        <label>
          Topic or story
          <textarea value={topic} onChange={(e) => setTopic(e.target.value)} rows={4} maxLength={2000} required placeholder="A cat learns to fly" />
        </label>
        <div className="row">
          <label>
            Style
            <select value={preset} onChange={(e) => setPreset(e.target.value)}>
              {Object.values(STYLE_PRESETS).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Pages
            <select value={pages} onChange={(e) => setPages(Number(e.target.value))}>
              {[1, 4, 8, 12, 16, 20, 24].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          {pages === 1 && (
            <label>
              Panels
              <select value={panels} onChange={(e) => setPanels(Number(e.target.value))}>
                {[4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <p className="muted">
          {pages === 1
            ? 'Page: portrait, 2000 x 3000 px (2:3). The layout picks the panel shapes.'
            : 'Pages: portrait, 2000 x 3000 px. The story is planned first, then written and drawn a page at a time, 4 to 6 panels each.'}
        </p>
        <div className="row">
          <label>
            Text model
            <select value={llm} onChange={(e) => setLlm(e.target.value)}>
              <option value="">Default ({info?.defaults.llm ?? '...'})</option>
              {info?.options.llm.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
          <label>
            Image model
            <select value={image} onChange={(e) => setImage(e.target.value)}>
              <option value="">Default ({info?.defaults.image ?? '...'})</option>
              {info?.options.image.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={footer} onChange={(e) => setFooter(e.target.checked)} />
          Add the &quot;Made with Panelsmith, AI-generated images&quot; footer
        </label>
        {info && (
          <p className="estimate">
            Estimated cost: {usd(info.estimate.usd)}
            {info.estimate.unknown > 0 && ` + ${info.estimate.unknown} call(s) with unknown price`} for {info.estimate.calls} calls. List price; a free tier may apply.
          </p>
        )}
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy || !topic.trim()}>
          {busy ? 'Creating...' : 'Generate'}
        </button>
      </form>
      <div>
        <ProviderSettings info={info} />
        {recent.length > 0 && (
          <section className="card">
            <div className="section-head">
              <h2>Recent comics</h2>
              <button type="button" className="secondary" onClick={() => void compileAll()} disabled={compiling}>
                {compiling ? 'Compiling...' : 'Download all as PDF'}
              </button>
            </div>
            <p className="muted">One PDF with every finished comic, oldest first. Unfinished ones are left out.</p>
            {compileError && <p className="error">{compileError}</p>}
            <ul className="recent">
              {recent.map((p) => (
                <li key={p.id}>
                  <a href={`/projects/${p.id}`}>{p.title}</a>
                  <span className="muted">{new Date(p.createdAt).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}
