'use client'

import { useState } from 'react'
import type { Panel } from '../../core/types'

interface Props {
  panel: Panel
  index: number
  busy: boolean
  onRegenerate: () => void
  onRevert: () => void
  onSave: (edit: { description: string; bubbles: { id: string; text: string }[] }) => void
  imageUrl: (ref: string) => string
}

export function PanelCard({ panel, index, busy, onRegenerate, onRevert, onSave, imageUrl }: Props) {
  const [description, setDescription] = useState(panel.description)
  const [texts, setTexts] = useState(() => Object.fromEntries(panel.bubbles.map((b) => [b.id, b.text])))
  const dirty = description !== panel.description || panel.bubbles.some((b) => texts[b.id] !== b.text)
  const canRevert = panel.imageHistory.length > 1 && panel.image !== panel.imageHistory[0]

  return (
    <article className="panel-card">
      <div className="thumb">{panel.image ? <img src={imageUrl(panel.image)} alt={`Panel ${index + 1}`} /> : <span className="muted">not drawn</span>}</div>
      <div className="body">
        <h3>
          Panel {index + 1} <span className="tag">{panel.shot}</span> <span className={`tag status-${panel.status}`}>{panel.status}</span>
        </h3>
        <label>
          Description
          <textarea value={description} rows={2} onChange={(e) => setDescription(e.target.value)} />
        </label>
        {panel.bubbles.map((b) => (
          <label key={b.id}>
            <span className="muted">{b.kind}</span>
            <input value={texts[b.id] ?? ''} maxLength={140} onChange={(e) => setTexts({ ...texts, [b.id]: e.target.value })} />
          </label>
        ))}
        <div className="actions">
          <button type="button" disabled={!dirty || busy} onClick={() => onSave({ description, bubbles: panel.bubbles.map((b) => ({ id: b.id, text: texts[b.id] ?? b.text })) })}>
            Save text
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={onRegenerate}>
            {panel.image ? 'Regenerate' : 'Draw'}
          </button>
          <button type="button" className="secondary" disabled={busy || !canRevert} onClick={onRevert}>
            Revert
          </button>
        </div>
      </div>
    </article>
  )
}
