'use client'

import { useEffect, useState } from 'react'
import { api } from './api'

export interface ProviderInfo {
  fake: boolean
  keys: Record<string, boolean>
  defaults: { llm: string; image: string }
  options: { llm: string[]; image: string[] }
  estimate: { usd: number; unknown: number; calls: number }
}

/** Loads provider info for the given picks, panel and page count. Keys come back as booleans only. */
export function useProviders(picks: { llm: string; image: string }, panels: number, pages = 1): ProviderInfo | null {
  const [info, setInfo] = useState<ProviderInfo | null>(null)
  useEffect(() => {
    const q = new URLSearchParams({ panels: String(panels), pages: String(pages) })
    if (picks.llm) q.set('llm', picks.llm)
    if (picks.image) q.set('image', picks.image)
    api<ProviderInfo>(`/api/providers?${q}`).then(setInfo, () => setInfo(null))
  }, [picks.llm, picks.image, panels, pages])
  return info
}

export function ProviderSettings({ info }: { info: ProviderInfo | null }) {
  if (!info) return null
  return (
    <section className="card">
      <h2>Providers</h2>
      {info.fake && <p className="note">Fake providers are on (PROVIDERS=fake or PANELSMITH_FAKE=1). Nothing is sent anywhere and nothing costs money.</p>}
      <ul className="keys">
        {Object.entries(info.keys).map(([name, present]) => (
          <li key={name}>
            <code>{name}</code>
            <span className={present ? 'ok' : 'missing'}>{present ? 'set' : 'not set'}</span>
          </li>
        ))}
      </ul>
      <p className="muted">Keys are read from <code>.env.local</code> on the server. This page only learns whether each one exists.</p>
    </section>
  )
}
