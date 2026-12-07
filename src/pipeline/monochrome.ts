import type { StylePresetId } from '../core/types'
import { decodePng, encodePng } from '../providers/sheet-crop'
import { STYLE_PRESETS } from './styles'

/**
 * Black-and-white styles get black-and-white pixels. The image model reads "indigo kimono" in a
 * character's look as a reason to colour, whatever the style says, and a colour sheet then turns
 * some panels blue and others grey. A PNG this cannot decode is returned as it is.
 */
export function forStyle(png: Buffer, presetId: StylePresetId): Buffer {
  if (!STYLE_PRESETS[presetId].monochrome) return png
  let r
  try {
    r = decodePng(png)
  } catch {
    return png
  }
  if (!r) return png
  const { data, channels } = r
  for (let i = 0; i < data.length; i += channels) {
    // Rec. 601 luma: how bright the colour looks, so a red sash stays darker than a yellow one.
    const y = Math.round(0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!)
    data[i] = data[i + 1] = data[i + 2] = y
  }
  return encodePng(r)
}
