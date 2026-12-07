import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { exportPng } from '../src/export/png'
import { AI_SOURCE_TYPE, readPngChunks } from '../src/export/png-meta'
import { renderPageSvg } from '../src/render/page'
import { makeProject } from './page-fixture'

let dir: string

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'panelsmith-'))
  process.env.DATA_DIR = dir
})

afterEach(async () => {
  delete process.env.DATA_DIR
  await fs.rm(dir, { recursive: true, force: true })
})

async function exported() {
  const { project, page } = await makeProject(5)
  const svg = await renderPageSvg(project, page, { images: 'dataUri' })
  return { svg, png: exportPng(svg) }
}

describe('exportPng', () => {
  it('is 2000x3000', async () => {
    const { png } = await exported()
    const ihdr = readPngChunks(png)[0]!
    expect(ihdr.type).toBe('IHDR')
    expect(ihdr.data.readUInt32BE(0)).toBe(2000)
    expect(ihdr.data.readUInt32BE(4)).toBe(3000)
  })

  it('carries the IPTC AI source type in an iTXt XMP chunk, and a Software tEXt chunk', async () => {
    const { png } = await exported()
    const chunks = readPngChunks(png)
    const itxt = chunks.find((c) => c.type === 'iTXt')!
    expect(itxt.data.toString('latin1', 0, 17)).toBe('XML:com.adobe.xmp')
    expect(itxt.data.toString('utf8')).toContain(
      `<Iptc4xmpExt:DigitalSourceType>${AI_SOURCE_TYPE}</Iptc4xmpExt:DigitalSourceType>`,
    )
    expect(AI_SOURCE_TYPE.endsWith('compositeWithTrainedAlgorithmicMedia')).toBe(true)
    const text = chunks.find((c) => c.type === 'tEXt')!
    expect(text.data.toString('latin1')).toBe('Software\0Panelsmith')
    expect(chunks.at(-1)!.type).toBe('IEND')
  })

  it('has valid chunk CRCs', async () => {
    const { png } = await exported()
    const { crc32 } = await import('node:zlib')
    let pos = 8
    while (pos < png.length) {
      const len = png.readUInt32BE(pos)
      const body = png.subarray(pos + 4, pos + 8 + len)
      expect(png.readUInt32BE(pos + 8 + len)).toBe(crc32(body))
      pos += 12 + len
    }
  })

  it('contains the footer path in the SVG it was drawn from', async () => {
    const { svg } = await exported()
    expect(svg).toContain('data-footer="1"')
  })
})
