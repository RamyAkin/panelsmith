# Panelsmith

An open-source comic maker that runs on your machine. Give it a topic and it produces a finished comic, from one page up to a 30-page short manga, using your own API keys or local models.

Status: MVP. 1 to 30 pages per comic, 4 to 6 panels a page, 2000 x 3000 px pages. Paid APIs, local models, or a mix, on macOS, Linux and Windows.

https://github.com/user-attachments/assets/a1dafca7-108d-44f9-a905-bb93a7230be9

*The 85-second tour: install, pick your models, make a comic, fix a panel, export.*

![The editor with page 1 of a 20-page manga open: page tabs, the lettered page preview, character sheets and per-panel controls](docs/editor.jpg)

<p align="center">
  <img src="docs/sample-page.jpg" width="420" alt="A black-and-white manga page: a ramen stall by a harbour, a samurai behind the counter, a knife cutting leeks, a close-up of his face and a crowd outside">
  <br>
  <em>Page 1 of "The Bowl of Honor", made entirely on a laptop: script by a local model through Ollama, art by FLUX.2 klein 4B through mflux.</em>
</p>

## What you get

Panelsmith takes a topic through these steps:

1. A script, written by a text model. A one-page comic is written in one call. A longer comic starts with an outline (title, cast, and one story beat per page), and then each page is written in its own call, with the outline and the page before it in view.
2. Character sheets, drawn by an image model.
3. Panels, drawn by the image model with the character sheets passed back as references.
4. Speech bubbles and captions, lettered as vector paths. The image model never draws text, so the preview and the export match.
5. A PNG per page, and a PDF per comic for longer ones. "Download all as PDF" on the home page, or `panelsmith compile`, puts every finished page of every comic into one PDF, oldest comic first.

The web app and the command line run the same pipeline. In the web app, pick the number of pages on the form. The editor shows a tab per page, writes and draws one page at a time, and offers the finished pages as one PDF.

## Quick start

Needs Node 22 or newer. Works on macOS, Linux and Windows.

```sh
npm install
npm run demo        # no key, no model; writes out/demo-page.png
```

The demo uses fake providers, which draw flat coloured rectangles instead of art. They check that the pipeline and the lettering work. Nothing leaves your machine and nothing costs money.

Then pick models (next section), and start the web app:

```sh
cp .env.example .env.local   # fill in what you use
npm run dev                  # http://127.0.0.1:3000
```

For a production build, run `npm run build && npm start`. To run the web app with fake providers, use `PANELSMITH_FAKE=1 npm run dev`.

## Choosing models

Panelsmith needs a text model (script, and a vision check of each panel) and an image model. Each can be a paid API or a model on your own machine, in any mix. Settings go in `.env.local`, which the web app and the CLI both read. The browser never sees them; the settings panel on the home page shows only whether each key is set.

| | Text and panel check | Images |
|---|---|---|
| Paid | Anthropic, Gemini, OpenAI, or any OpenAI-compatible API | Gemini, OpenAI |
| Local, any platform | Ollama | Any server with the OpenAI images API, such as LocalAI |
| Local, Apple Silicon Mac | Ollama | mflux (FLUX.2 Klein), or the above |

Some ready-made mixes:

- **One paid key:** `GEMINI_API_KEY` runs everything. Image generation needs billing turned on for the key.
- **Fully local on a Mac:** `OLLAMA_MODEL` and `MFLUX_MODEL`. No key, $0 per comic.
- **Fully local on Linux or Windows:** `OLLAMA_MODEL` and `OPENAI_IMAGE_BASE_URL` pointing at a local images server.
- **Local script, paid art:** `OLLAMA_MODEL` and `GEMINI_API_KEY` (or `OPENAI_API_KEY`).

Local models set in `.env.local` become the defaults, ahead of any paid key. In the web form, or with `--llm` and `--image` on the CLI, you can pick another provider per comic. Each comic remembers the models it was made with.

Local models suit a stronger machine: 16 GB of memory or more and a recent GPU or Apple Silicon chip. On a lighter laptop, a paid API is quicker and usually draws better. Speed and quality depend on the models you pick, so try a couple and keep what works on your hardware.

### Paid APIs

| Variable | Used for |
|---|---|
| `GEMINI_API_KEY` | Text, images and vision. One Gemini key runs everything. |
| `ANTHROPIC_API_KEY` | Script model. It is the default paid text model when set. `ANTHROPIC_BASE_URL` points it at a gateway. |
| `OPENAI_API_KEY` | Text and images. |
| `OPENAI_BASE_URL` | Base URL for the OpenAI-compatible text provider: OpenAI, OpenRouter, LM Studio, vLLM or another gateway. Text only. |
| `GEMINI_MODEL`, `GEMINI_IMAGE_MODEL`, `OPENAI_MODEL` | Override the default model IDs. Defaults: `gemini-3.5-flash`, `gemini-2.5-flash-image`, `gpt-4.1`. |

On the Gemini free tier, text works but image models have no quota: the first character sheet fails with a quota message. Google also withdraws older models for new keys; if a model is refused, set `GEMINI_MODEL` to one your key lists.

### Local text with Ollama

`--llm ollama` writes the script and runs the panel check with models served by [Ollama](https://ollama.com), on macOS, Linux or Windows. It needs no key and costs nothing per call. Two models share the work: a text model writes the script (`OLLAMA_MODEL`, default `qwen3:8b`), and a vision model looks at each drawn panel (`OLLAMA_VISION_MODEL`, default `qwen3-vl:8b`). Pull them first:

```sh
ollama pull qwen3:8b
ollama pull qwen3-vl:8b
```

`OLLAMA_HOST` points at a server other than `http://127.0.0.1:11434`.

Qwen vision models give boxes x first, Gemini y first, and each answers in its own order whatever the prompt asks. The check asks Qwen models for x first. `qwen3.5:2b` also works and loads faster, but on test panels it dropped or misplaced heads that `qwen3-vl:8b` found. Neither catches every character drawn twice.

Each request tells Ollama to unload the model as soon as it answers. A 9B model holds about 6 GB and a local image model about 8 GB, so on a 16 to 18 GB machine the two take turns instead of sitting in memory together. Loading costs a few seconds per call.

### Local images on any platform

`OPENAI_IMAGE_BASE_URL` sends image calls to any server that speaks the OpenAI `/images/generations` and `/images/edits` API, for example [LocalAI](https://localai.io). Set `OPENAI_IMAGE_MODEL` to the model name that server uses. No key is needed unless the server asks for one, in which case `OPENAI_API_KEY` is sent. Once the URL is set, that server is the default image provider.

Character consistency depends on `/images/edits`: panels pass each character's sheet as a reference image. A server without edits can still draw sheets, but panels that need references will fail. Such models have no price entry, so a budgeted run needs `--allow-unpriced`.

Ollama's own image generation is not used: Ollama 0.40.19 on macOS answers "image generation models are not currently supported".

### Local images on a Mac (mflux)

`--image mflux` draws with FLUX.2 Klein 4B on an Apple Silicon Mac through the [mflux](https://github.com/filipstrand/mflux) CLI. It needs no key and costs nothing per image. Install the CLI with `uv tool install mflux`, then save the weights once (a large download):

```sh
mflux-save --model flux2-klein-4b --path ~/Models/flux2-klein-4b_8bit --quantize 8
```

`MFLUX_MODEL` points at the saved folder. When it is set, mflux is the default image provider. Panelsmith runs mflux with `HF_HUB_OFFLINE=1`, so a render never starts a download; missing weights fail with a message instead. The web form hides mflux on other platforms.

Character sheets show each character several times. Given a whole sheet, FLUX.2 Klein tends to copy its layout and draw the character twice, each copy slightly different. So the mflux provider sends only the leftmost figure on the sheet (the front view), cropped from the white background.

Memory: each render loads the whole model, roughly 8 GB. Renders default to 0.6 megapixels with one reference image, which suits a 16 to 18 GB Mac; `MFLUX_MEGAPIXELS` and `MFLUX_MAX_REFS` raise them. Panelsmith runs one mflux render at a time per process, with `--low-ram` and a 2.5 GB MLX cache cap. Don't run the CLI and the web server side by side on a 16 or 18 GB Mac: each keeps its own queue, so two renders could overlap.

### How the pipeline keeps characters consistent

The panel prompt takes a referenced character's looks from the picture alone and names them as "the person in reference image 1". A text description that disagrees with the sheet makes the model draw both. A panel whose description names a character also gets that character's sheet, even if the script left them off the panel's cast; otherwise the model invents a stranger, often a lookalike.

After drawing, the check counts how many times each named character appears; bystanders and crowds don't count. A panel that shows a character twice is drawn again, up to twice, and the attempt with the fewest duplicates is kept. The check also boxes heads, hands and held objects, and bubbles keep off them.

Black-and-white styles are turned to greyscale after drawing. A look that names colours ("indigo kimono") otherwise pulls the image model into colour.

### Other settings

`PROVIDERS=fake` and `PANELSMITH_FAKE=1` both force fake providers. `DATA_DIR` moves project storage from the app's `projects/` folder. The CLI uses that same folder wherever you run it from, so its comics show up in the web app. A variable already set in the shell wins over `.env.local`.

## Command line

```sh
npm run make -- "a cat learns to fly" --out page.png
# or, after npm link:
panelsmith "a cat learns to fly" --out page.png

# a 20-page manga, fully local; draws the first 4 pages now
panelsmith "a retired samurai opens a ramen stall" --pages 20 --draw 4 --llm ollama --image mflux --out ramen.pdf

# every finished comic in one PDF
panelsmith compile --out comics.pdf
```

| Option | Meaning |
|---|---|
| `--out <file>` | Output file. A PNG for one page (default `page.png`), a PDF for more (default `comic.pdf`). |
| `--style <id>` | Style preset. Default `manga-bw`. Run with `--help` for the list. |
| `--panels <n>` | 4 to 6. Default 5. One-page comics only; pages of a longer comic get 4 to 6 panels each, as the script needs. |
| `--pages <n>` | 1 to 30. Default 1. |
| `--draw <n>` | Write and draw only the first n pages now. "Continue generating" in the web app does the rest. |
| `--llm <id>` | `anthropic`, `openai-compatible`, `gemini`, `ollama` or `fake`. |
| `--image <id>` | `gemini-image`, `openai-image` (also a local images server), `mflux` or `fake`. |
| `--budget <usd>` | Stop before a call that would pass this total. |
| `--allow-unpriced` | Allow a budgeted run to use a model with no listed price. |
| `--no-footer` | Leave off the AI-generated footer. |
| `--fake` | Use fake providers. |

Progress goes to stderr. The output path, project id and cost go to stdout.

## Budgets and cost

Every call is recorded with its token and image counts, and the editor shows the running total. Ollama and mflux calls are recorded at $0. Prices are list prices from `src/providers/prices.ts`. They may be out of date, and a free tier may apply. A one-page comic is about 1 script call, 2 character sheets and 5 panel images. A 20-page comic is about 21 script calls, 2 sheets and 100 panels.

A model that is missing from the price table shows as "unknown", never as $0. With a budget set, the run fails closed: it refuses to start a call to an unpriced model. Add a price to the table, drop the budget, or pass `--allow-unpriced` (or set `PANELSMITH_ALLOW_UNPRICED=1`). `gemini-3.5-flash`, the default Gemini text model, has no entry yet.

Before each call, its estimated cost is reserved in the project folder (`reserved.json`, under a lock file), so the CLI and the web server working on one project share the cap. A script whose first reply needs repair checks the budget again before the second call.

The web form has no budget field yet. Budgets work from the CLI and the API.

## What is sent where

Your topic, the script, and the character and panel descriptions go to the providers you configure, and only to them. Character sheets go back to the image provider as references for each panel. There is no telemetry and no Panelsmith server. Projects are saved as plain files under `projects/`.

## Security notes

The dev and production servers bind to 127.0.0.1 only. Every `/api` route checks the `Host` and `Origin` headers and rejects requests that do not come from the local origin, and POST bodies must be JSON. This is meant to stop a web page in your browser from driving your keys through DNS rebinding or a cross-site request. Do not expose the server on a network.

## Known limitations

- Lettering supports Latin text only (Comic Neue and Bangers). Dialogue in Japanese, Chinese, Korean or other scripts renders as empty boxes and does not wrap. Write topics so the dialogue comes out in English.

## Responsible use

Panelsmith is a tool for writers and creators who cannot draw: storyboards, pitches, personal stories. Style presets are generic descriptions, and none names a living artist.

Exported PNGs carry an IPTC `DigitalSourceType` of `compositeWithTrainedAlgorithmicMedia` in XMP and a `Software` tag. The footer "Made with Panelsmith · AI-generated images" is on by default. You can turn it off per comic, but please say where the images came from when you share them. Check the terms of your image provider before you publish or sell the result.

## Development

```sh
npm test            # offline; keys and model settings in your shell are ignored
npm run typecheck
npm run build
```

CI runs the same steps, plus the demo, on Linux, macOS and Windows. Issues and pull requests are welcome; if a provider fails for you, open an issue with the error message. Please run the tests first, and keep provider calls behind the interfaces in `src/providers/types.ts`.

## Licence

Apache-2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE). The bundled fonts are SIL OFL 1.1. [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists the npm packages, fonts and local models Panelsmith uses, with their licences.
