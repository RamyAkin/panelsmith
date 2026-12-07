import { describe, expect, it } from 'vitest'
import { STYLE_PRESETS, stylePrompt } from '../src/pipeline/styles'

describe('styles', () => {
  it('no preset names an artist or imitates one', () => {
    for (const p of Object.values(STYLE_PRESETS)) {
      expect(p.prompt).not.toMatch(/style of|in the manner of/i)
    }
  })
  it('appends extra text', () => {
    expect(stylePrompt('noir', ' rainy ')).toMatch(/, rainy$/)
  })
})

describe('monochrome styles', () => {
  it('turn a colour PNG grey for black-and-white presets and leave other styles alone', async () => {
    const { forStyle } = await import('../src/pipeline/monochrome')
    const { decodePng, encodePng } = await import('../src/providers/sheet-crop')
    // One indigo pixel, one red pixel.
    const png = encodePng({ width: 2, height: 1, channels: 3, data: Buffer.from([60, 70, 140, 200, 30, 30]) })
    const grey = decodePng(forStyle(png, 'manga-bw'))!
    expect([...grey.data]).toEqual([75, 75, 75, 81, 81, 81])
    expect(forStyle(png, 'webtoon-soft')).toBe(png)
    expect(forStyle(Buffer.from('not a png'), 'manga-bw').toString()).toBe('not a png')
  })
})
