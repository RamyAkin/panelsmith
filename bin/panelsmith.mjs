#!/usr/bin/env node
// Runs src/cli.ts through tsx so `panelsmith "topic"` works without a build step.
import { fileURLToPath } from 'node:url'
import { register } from 'tsx/esm/api'

// Comics go to the app's own projects folder, wherever this is run from, so the web app shows
// them too. DATA_DIR still wins.
process.env.DATA_DIR ||= fileURLToPath(new URL('../projects', import.meta.url))

register()
const { loadLocalEnv, main } = await import('../src/cli.ts')
loadLocalEnv()
process.exitCode = await main(process.argv.slice(2))
