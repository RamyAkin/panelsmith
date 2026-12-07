import { describe, expect, it } from 'vitest'
import { cropToFirstFigure, decodePng, encodePng, type Raster } from '../src/providers/sheet-crop'

/** White canvas with dark rectangles [x0, y0, x1, y1]. */
function sheet(w: number, h: number, blocks: [number, number, number, number][]): Buffer {
  const data = Buffer.alloc(w * h * 3, 255)
  for (const [x0, y0, x1, y1] of blocks)
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.fill(40, (y * w + x) * 3, (y * w + x) * 3 + 3)
  const r: Raster = { width: w, height: h, channels: 3, data }
  return encodePng(r)
}

describe('cropToFirstFigure', () => {
  it('round-trips through its own encoder', () => {
    const png = sheet(20, 10, [[2, 2, 5, 5]])
    const r = decodePng(png)!
    expect([r.width, r.height, r.channels]).toEqual([20, 10, 3])
    expect(r.data[(3 * 20 + 3) * 3]).toBe(40)
  })

  it('keeps only the leftmost figure of a sheet, cropped to its height', () => {
    const png = sheet(400, 200, [
      [20, 30, 100, 190],
      [160, 20, 240, 190],
      [300, 10, 380, 60],
    ])
    const r = decodePng(cropToFirstFigure(png))!
    // Figure 20..100 wide plus 2% (8 px) padding each side; 30..189 tall plus padding.
    expect(r.width).toBe(96)
    expect(r.height).toBe(176)
  })

  it('leaves a single figure, a blank image and a non-PNG unchanged', () => {
    const one = sheet(200, 100, [[50, 10, 150, 90]])
    expect(cropToFirstFigure(one)).toBe(one)
    const blank = sheet(50, 50, [])
    expect(cropToFirstFigure(blank)).toBe(blank)
    const junk = Buffer.from('not a png')
    expect(cropToFirstFigure(junk)).toBe(junk)
  })
})
