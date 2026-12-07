import { crc32 } from 'node:zlib'

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export const AI_SOURCE_TYPE = 'http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia'

export interface PngChunk {
  type: string
  data: Buffer
}

export function readPngChunks(png: Buffer): PngChunk[] {
  if (!png.subarray(0, 8).equals(SIGNATURE)) throw new Error('Not a PNG')
  const chunks: PngChunk[] = []
  let pos = 8
  while (pos + 8 <= png.length) {
    const len = png.readUInt32BE(pos)
    const type = png.toString('latin1', pos + 4, pos + 8)
    chunks.push({ type, data: png.subarray(pos + 8, pos + 8 + len) })
    pos += 12 + len
  }
  return chunks
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'latin1')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, crc])
}

/** tEXt: keyword, NUL, Latin-1 text. */
function textChunk(keyword: string, text: string): Buffer {
  return chunk('tEXt', Buffer.concat([Buffer.from(keyword, 'latin1'), Buffer.from([0]), Buffer.from(text, 'latin1')]))
}

/** iTXt, uncompressed: keyword, NUL, flag 0, method 0, empty language, empty translated keyword, UTF-8 text. */
function itxtChunk(keyword: string, text: string): Buffer {
  return chunk(
    'iTXt',
    Buffer.concat([Buffer.from(keyword, 'latin1'), Buffer.from([0, 0, 0, 0, 0]), Buffer.from(text, 'utf8')]),
  )
}

function xmpPacket(software: string): string {
  return (
    `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>` +
    `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
    `<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-12/" xmlns:xmp="http://ns.adobe.com/xap/1.0/">` +
    `<Iptc4xmpExt:DigitalSourceType>${AI_SOURCE_TYPE}</Iptc4xmpExt:DigitalSourceType>` +
    `<xmp:CreatorTool>${software}</xmp:CreatorTool>` +
    `</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
  )
}

/** Inserts the AI-label XMP (iTXt) and a Software tEXt chunk right after IHDR. */
export function addAiLabel(png: Buffer, software = 'Panelsmith'): Buffer {
  if (!png.subarray(0, 8).equals(SIGNATURE)) throw new Error('Not a PNG')
  const ihdrEnd = 8 + 12 + png.readUInt32BE(8)
  return Buffer.concat([
    png.subarray(0, ihdrEnd),
    textChunk('Software', software),
    itxtChunk('XML:com.adobe.xmp', xmpPacket(software)),
    png.subarray(ihdrEnd),
  ])
}
