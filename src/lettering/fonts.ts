import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as opentypeModule from 'opentype.js'
import type { Font } from 'opentype.js'

// Node loads opentype.js as CommonJS (only a default export); Next/Turbopack loads the ESM build (named exports only).
const opentype = ((opentypeModule as unknown as { default?: typeof opentypeModule }).default ?? opentypeModule)

export type FontKind = 'dialogue' | 'dialogueBold' | 'shout'

const FILES: Record<FontKind, string> = {
  dialogue: 'ComicNeue-Regular.ttf',
  dialogueBold: 'ComicNeue-Bold.ttf',
  shout: 'Bangers-Regular.ttf',
}

/**
 * Fonts are vendored under assets/fonts (all SIL OFL 1.1). FONTS_DIR overrides the folder. Otherwise the
 * folder next to this module is used, so the CLI works from any cwd; the cwd copy is a fallback for bundled builds.
 */
function fontsDir(): string {
  if (process.env.FONTS_DIR) return process.env.FONTS_DIR
  const fromCwd = path.join(process.cwd(), 'assets', 'fonts')
  try {
    const fromModule = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'fonts')
    return fs.existsSync(path.join(fromModule, FILES.dialogue)) ? fromModule : fromCwd
  } catch {
    return fromCwd
  }
}

const cache = new Map<string, Font>()

/**
 * opentype.js 2.0 applies `ccmp` to every string, whatever the render options say, and throws on
 * Bangers' chained-context lookup (lookupType 6, format 2): any two letters in a shout crashed.
 * Latin lettering needs no glyph composition, so the feature is renamed. Renamed, not removed:
 * script tables point at features by index, and filtering the list shifts those indexes.
 */
function disableCcmp(font: Font): void {
  const gsub = (font.tables as { gsub?: { features?: { tag: string }[] } }).gsub
  for (const f of gsub?.features ?? []) if (f.tag === 'ccmp') f.tag = 'xcmp'
}

export function loadFont(kind: FontKind): Font {
  const file = path.join(fontsDir(), FILES[kind])
  let font = cache.get(file)
  if (!font) {
    const buf = fs.readFileSync(file)
    font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer)
    disableCcmp(font)
    cache.set(file, font)
  }
  return font
}

/** Loads every font now, so a missing one fails before any paid call. */
export function assertFontsLoad(): void {
  for (const kind of Object.keys(FILES) as FontKind[]) {
    try {
      loadFont(kind)
    } catch (e) {
      throw new Error(`Could not load the ${FILES[kind]} font from ${fontsDir()}: ${(e as Error).message}`)
    }
  }
}

/** Line height as a multiple of the font size. */
export const LINE_HEIGHT = 1.2

export function textWidth(font: Font, text: string, size: number): number {
  return font.getAdvanceWidth(text, size)
}

/** SVG path data for one line of text with its baseline at (x, y). */
export function textPath(font: Font, text: string, x: number, y: number, size: number): string {
  return font.getPath(text, x, y, size).toPathData(1)
}
