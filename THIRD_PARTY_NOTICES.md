# Third-party notices

Panelsmith is Apache-2.0. It uses the software, fonts and models below, each under its own licence.

## npm packages

These are the runtime dependencies. Their licence texts ship inside `node_modules` after `npm install`.

| Package | Version | Licence |
|---|---|---|
| [@resvg/resvg-js](https://github.com/yisibl/resvg-js) | 2.6.2 | MPL-2.0 |
| [fflate](https://github.com/101arrowz/fflate) | 0.8.3 | MIT |
| [next](https://github.com/vercel/next.js) | 16.5.0 | MIT |
| [opentype.js](https://github.com/opentypejs/opentype.js) | 2.0.0 | MIT |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | 1.17.1 | MIT |
| [react](https://github.com/facebook/react), react-dom | 19.3.1 | MIT |
| [zod](https://github.com/colinhacks/zod) | 4.6.7 | MIT |

resvg-js is used unmodified. MPL-2.0 applies file by file, so it does not change the licence of Panelsmith's own code.

## Fonts bundled in `assets/fonts`

| Font | Licence | Licence file |
|---|---|---|
| [Comic Neue](https://github.com/crozynski/comicneue) | SIL OFL 1.1 | `assets/fonts/OFL-ComicNeue.txt` |
| [Bangers](https://github.com/googlefonts/bangers) | SIL OFL 1.1 | `assets/fonts/OFL-Bangers.txt` |

## Local models (downloaded by you, not shipped)

| Model | Used for | Licence |
|---|---|---|
| [Qwen3 8B](https://huggingface.co/Qwen/Qwen3-8B) (`qwen3:8b`) | Script | Apache-2.0 |
| [Qwen3-VL 8B](https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct) (`qwen3-vl:8b`) | Panel check | Apache-2.0 |
| [FLUX.2 Klein 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) (through mflux) | Images | Apache-2.0 |

Tools: [Ollama](https://github.com/ollama/ollama) is MIT and [mflux](https://github.com/filipstrand/mflux) is MIT. Other models you point Panelsmith at keep their own licences. Paid APIs (Anthropic, Gemini, OpenAI) fall under each provider's terms of service.

## Files in `docs/`

- `sample-page.jpg` and the pages in the tour video were made with Panelsmith, using Qwen through Ollama and FLUX.2 Klein 4B through mflux.
- The tour video in the README uses the fonts Dela Gothic One, Zen Kaku Gothic New and IBM Plex Mono, all SIL OFL 1.1, from Google Fonts. Its music was synthesised in code for this video and has no third-party samples.
