import { crc32, deflateSync, inflateSync } from 'node:zlib'
import { readPngChunks } from '../export/png-meta'

/** A decoded 8-bit RGB or RGBA image. */
export interface Raster {
  width: number
  height: number
  channels: 3 | 4
  data: Buffer
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/** Decodes a non-interlaced 8-bit RGB/RGBA PNG; returns null for any other kind. */
export function decodePng(png: Buffer): Raster | null {
  const chunks = readPngChunks(png)
  const ihdr = chunks.find((c) => c.type === 'IHDR')?.data
  if (!ihdr) return null
  const width = ihdr.readUInt32BE(0)
  const height = ihdr.readUInt32BE(4)
  const depth = ihdr[8]
  const colour = ihdr[9]
  const interlace = ihdr[12]
  if (depth !== 8 || interlace !== 0 || (colour !== 2 && colour !== 6)) return null
  const channels = colour === 6 ? 4 : 3
  const raw = inflateSync(Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data)))
  const stride = width * channels
  const data = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const row = y * stride
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? data[row + i - channels]! : 0
      const b = y > 0 ? data[row - stride + i]! : 0
      const c = y > 0 && i >= channels ? data[row - stride + i - channels]! : 0
      const x = src[i]!
      data[row + i] =
        filter === 0 ? x
        : filter === 1 ? x + a
        : filter === 2 ? x + b
        : filter === 3 ? x + ((a + b) >> 1)
        : x + paeth(a, b, c)
    }
  }
  return { width, height, channels, data }
}

export function encodePng(r: Raster): Buffer {
  const stride = r.width * r.channels
  const raw = Buffer.alloc((stride + 1) * r.height)
  for (let y = 0; y < r.height; y++) r.data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, 'latin1')
    data.copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
    return out
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(r.width, 0)
  ihdr.writeUInt32BE(r.height, 4)
  ihdr[8] = 8
  ihdr[9] = r.channels === 4 ? 6 : 2
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

function crop(r: Raster, x0: number, y0: number, x1: number, y1: number): Raster {
  const w = x1 - x0
  const h = y1 - y0
  const data = Buffer.alloc(w * h * r.channels)
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * r.width + x0) * r.channels
    r.data.copy(data, y * w * r.channels, from, from + w * r.channels)
  }
  return { width: w, height: h, channels: r.channels, data }
}

/** Dark enough to be drawing rather than the sheet's white background. */
const INK = 225

/**
 * Character sheets show one character several times (front, three-quarter and side views, head
 * close-ups). An edit model given the whole sheet tends to copy that layout and draw the character
 * twice, each copy a little different. This keeps only the leftmost figure, the front view the sheet
 * prompt asks for first, found as the first run of inked columns on the white background.
 * Anything it can't read (not a PNG it decodes, no clear gap between figures) comes back unchanged.
 */
export function cropToFirstFigure(png: Buffer): Buffer {
  let r: Raster | null
  try {
    r = decodePng(png)
  } catch {
    return png
  }
  if (!r) return png
  const { width, height, channels, data } = r
  const inked = (x: number, y: number) => {
    const i = (y * width + x) * channels
    if (channels === 4 && data[i + 3]! < 32) return false
    return data[i]! < INK || data[i + 1]! < INK || data[i + 2]! < INK
  }
  // A column counts as part of a figure when more than 0.5% of its pixels are ink (ignores specks).
  const colInk = new Array<boolean>(width)
  for (let x = 0; x < width; x++) {
    let n = 0
    for (let y = 0; y < height; y++) if (inked(x, y)) n++
    colInk[x] = n > height * 0.005
  }
  const minGap = Math.max(4, Math.round(width * 0.015))
  const runs: [number, number][] = []
  let start = -1
  let blank = 0
  for (let x = 0; x <= width; x++) {
    const on = x < width && colInk[x]
    if (on) {
      if (start < 0) start = x
      blank = 0
    } else if (start >= 0 && (++blank >= minGap || x === width)) {
      runs.push([start, x - blank + 1])
      start = -1
      blank = 0
    }
  }
  const figures = runs.filter(([a, b]) => b - a > width * 0.08)
  if (figures.length < 2) return png
  const [fx0, fx1] = figures[0]!
  let top = height
  let bottom = 0
  for (let y = 0; y < height; y++)
    for (let x = fx0; x < fx1; x++)
      if (inked(x, y)) {
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
        break
      }
  if (bottom <= top) return png
  const pad = Math.round(width * 0.02)
  const box = crop(
    r,
    Math.max(0, fx0 - pad),
    Math.max(0, top - pad),
    Math.min(width, fx1 + pad),
    Math.min(height, bottom + pad + 1),
  )
  return encodePng(box)
}
