import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { PAGE_COUNT, PAGE_PANELS } from './config'
import { createProject, listProjects } from './core/storage'
import type { StylePresetId } from './core/types'
import { assertFontsLoad } from './lettering/fonts'
import { compileBook } from './export/book'
import { exportPng } from './export/png'
import { runPipeline } from './pipeline/run'
import { STYLE_PRESETS } from './pipeline/styles'
import { ledgerTotal } from './providers/ledger'
import { renderPageSvg } from './render/page'
import { toErrorResponse } from './server/http'
import { IMAGE_IDS, LLM_IDS, defaultPicks, isFake, picksSchema, resolveImage, resolveLLM } from './server/providers'

const USAGE = `Usage: panelsmith "topic" [--out page.png] [--style manga-bw] [--panels 5] [--pages 1] [--draw <n>] [--fake]
                 [--llm <${LLM_IDS.join('|')}>] [--image <${IMAGE_IDS.join('|')}>] [--budget <usd>] [--allow-unpriced] [--no-footer]
       panelsmith compile [--out comics.pdf] [--fake]

Writes one finished comic page as a PNG. With --pages above 1 (up to ${PAGE_COUNT.max}) it plans a longer comic and writes its
finished pages as one PDF (default comic.pdf); --draw draws only the first n pages now. "compile" puts every finished comic into one PDF. Keys come from the environment (ANTHROPIC_API_KEY,
GEMINI_API_KEY, OPENAI_API_KEY). --fake (or PANELSMITH_FAKE=1) uses fake providers: no key, no cost.
Styles: ${Object.keys(STYLE_PRESETS).join(', ')}`

interface Io {
  log: (s: string) => void
  err: (s: string) => void
}

/** `panelsmith compile`: every finished comic in one PDF, like the web app's "Download all as PDF". */
async function compile(argv: string[], io: Io): Promise<number> {
  let out: string
  try {
    const v = parseArgs({ args: argv, options: { out: { type: 'string', default: 'comics.pdf' }, fake: { type: 'boolean', default: false } } }).values
    out = v.out!
    if (v.fake) process.env.PANELSMITH_FAKE = '1'
  } catch (e) {
    io.err(`${(e as Error).message}\n\n${USAGE}`)
    return 2
  }
  try {
    assertFontsLoad()
    const book = await compileBook(await listProjects(), {
      onPage: (done, total) => io.err(`page ${done}/${total}`),
      includePlaceholders: isFake(),
    })
    if (book.pages === 0) {
      io.err('No finished comics yet. Finish one before you compile.')
      return 1
    }
    const file = path.resolve(out)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, book.pdf)
    const left = [
      book.skipped.length ? `${book.skipped.length} unfinished` : '',
      book.placeholders ? `${book.placeholders} drawn by the fake provider` : '',
    ].filter(Boolean)
    io.log(`${file}\n${book.pages} page(s)${left.length ? `; left out ${left.join(', ')}` : ''}`)
    return 0
  } catch (e) {
    io.err(`Error: ${(e as Error).message}`)
    return 1
  }
}

/**
 * Reads the app's .env.local, as the web app does, so the CLI finds the same keys and local model
 * folders (MFLUX_MODEL, OLLAMA_MODEL) wherever it is run from. Variables already set win.
 */
export function loadLocalEnv(file = fileURLToPath(new URL('../.env.local', import.meta.url))): void {
  if (existsSync(file)) process.loadEnvFile(file)
}

/** Runs the same pipeline as the web app, headless. Returns the exit code. */
export async function main(argv: string[], io: Io = { log: console.log, err: console.error }): Promise<number> {
  if (argv[0] === 'compile') return compile(argv.slice(1), io)
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        topic: { type: 'string' },
        out: { type: 'string' },
        style: { type: 'string', default: 'manga-bw' },
        panels: { type: 'string', default: '5' },
        pages: { type: 'string', default: '1' },
        draw: { type: 'string' },
        llm: { type: 'string' },
        image: { type: 'string' },
        budget: { type: 'string' },
        fake: { type: 'boolean', default: false },
        'allow-unpriced': { type: 'boolean', default: false },
        'no-footer': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    })
  } catch (e) {
    io.err(`${(e as Error).message}\n\n${USAGE}`)
    return 2
  }
  const { values, positionals } = parsed
  const topic = (values.topic ?? positionals.join(' ')).trim()
  if (values.help || !topic) {
    io.err(USAGE)
    return values.help ? 0 : 2
  }
  const panels = Number(values.panels)
  const pages = Number(values.pages)
  const draw = values.draw === undefined ? pages : Number(values.draw)
  const out = values.out ?? (pages > 1 ? 'comic.pdf' : 'page.png')
  const budget = values.budget === undefined ? null : Number(values.budget)
  const picks = picksSchema.safeParse({ llm: values.llm, image: values.image })
  const problem = !(values.style! in STYLE_PRESETS)
    ? `Unknown style "${values.style}".`
    : !Number.isInteger(panels) || panels < PAGE_PANELS.min || panels > PAGE_PANELS.max
      ? `--panels must be ${PAGE_PANELS.min} to ${PAGE_PANELS.max}.`
      : !Number.isInteger(pages) || pages < PAGE_COUNT.min || pages > PAGE_COUNT.max
        ? `--pages must be ${PAGE_COUNT.min} to ${PAGE_COUNT.max}.`
        : !Number.isInteger(draw) || draw < 1 || draw > pages
          ? '--draw must be 1 to the number of pages.'
          : pages > 1 && !out.toLowerCase().endsWith('.pdf')
            ? 'A comic of more than one page is written as a PDF: give --out a .pdf name.'
            : budget !== null && !(budget > 0)
        ? '--budget must be a positive number.'
        : !picks.success
          ? '--llm or --image is not a known provider.'
          : null
  if (problem || !picks.success) {
    io.err(`${problem}\n\n${USAGE}`)
    return 2
  }
  if (values.fake) process.env.PANELSMITH_FAKE = '1'
  if (values['allow-unpriced']) process.env.PANELSMITH_ALLOW_UNPRICED = '1'

  try {
    assertFontsLoad()
  } catch (e) {
    io.err(`Error: ${(e as Error).message}`)
    return 1
  }

  try {
    const llm = resolveLLM(picks.data, { topic, panelCount: panels })
    const image = resolveImage(picks.data)
    const created = await createProject({
      title: topic.slice(0, 60),
      topic,
      style: { presetId: values.style as StylePresetId, extra: '' },
      showFooter: !values['no-footer'],
      budgetUsd: budget,
      providers: { llm: picks.data.llm ?? defaultPicks().llm, image: picks.data.image ?? defaultPicks().image },
    })
    let last = ''
    const project = await runPipeline(created.id, llm, image, {
      panelCount: panels,
      pageCount: pages,
      pages: draw,
      onProgress: ({ step, done, total }) => {
        const line = `${step} ${done}/${total}`
        if (line !== last) io.err(line)
        last = line
      },
    })
    const file = path.resolve(out)
    mkdirSync(path.dirname(file), { recursive: true })
    let made = ''
    if (pages > 1) {
      const book = await compileBook([project], { includePlaceholders: true, title: project.title })
      writeFileSync(file, book.pdf)
      made = `\n${book.pages} of ${pages} pages drawn${book.pages < pages ? '; "Continue generating" in the web app draws the rest' : ''}`
    } else {
      writeFileSync(file, exportPng(await renderPageSvg(project, project.pages[0]!, { images: 'dataUri' })))
    }
    const cost = ledgerTotal(project.ledger)
    io.log(`${file}${made}\nproject ${project.id}, cost $${cost.usd.toFixed(3)}${cost.unknown ? ` + ${cost.unknown} unknown` : ''} (list price)`)
    return 0
  } catch (e) {
    const body = (await toErrorResponse(e).json()) as { error: { message: string; detail?: string } }
    io.err(`Error: ${body.error.message}${body.error.detail ? `\n  ${body.error.detail}` : ''}`)
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadLocalEnv()
  process.exitCode = await main(process.argv.slice(2))
}
