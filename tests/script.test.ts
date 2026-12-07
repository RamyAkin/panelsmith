import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { fakeLLM } from '../src/providers/fake'
import type { FakeCallLog } from '../src/providers/fake'
import { ScriptError, writeScript } from '../src/pipeline/script'

const valid = readFileSync(path.join(__dirname, 'fixtures', 'script-valid.json'), 'utf8')

describe('writeScript', () => {
  it('accepts valid JSON, even inside a code fence', async () => {
    const llm = fakeLLM({ respond: '```json\n' + valid + '\n```' })
    const { script } = await writeScript(llm, 'cat flies')
    expect(script.panels).toHaveLength(5)
  })

  it('repairs malformed JSON with one retry that carries the error', async () => {
    const log: FakeCallLog = []
    const llm = fakeLLM({ respond: ['{ not json', valid], log })
    const { script, usage } = await writeScript(llm, 'cat flies')
    expect(script.title).toBe('Kit Learns To Fly')
    expect(log).toHaveLength(2)
    expect(log[1]!.kind === 'llm' && log[1]!.req.prompt).toContain('Your previous reply was rejected')
    expect(usage.inTokens).toBeGreaterThan(0)
  })

  it('throws ScriptError when invalid twice', async () => {
    const log: FakeCallLog = []
    await expect(writeScript(fakeLLM({ respond: 'nope', log }), 'x')).rejects.toBeInstanceOf(ScriptError)
    expect(log).toHaveLength(2)
  })

  it('rejects 4 bubbles in a panel, long bubbles and unknown speakers', async () => {
    const s = JSON.parse(valid)
    const b = s.panels[1].bubbles[0]
    const cases = [
      (x: typeof s) => (x.panels[1].bubbles = [b, b, b, b]),
      (x: typeof s) => (x.panels[1].bubbles[0].text = 'a'.repeat(141)),
      (x: typeof s) => (x.panels[1].bubbles[0].speaker = 'Ghost'),
      (x: typeof s) => (x.panels = x.panels.slice(0, 3)),
    ]
    for (const mutate of cases) {
      const bad = structuredClone(s)
      mutate(bad)
      await expect(writeScript(fakeLLM({ respond: JSON.stringify(bad) }), 'x')).rejects.toBeInstanceOf(ScriptError)
    }
  })
})
