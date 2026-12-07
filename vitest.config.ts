import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    // Image-heavy tests take 5 to 9 s on shared CI runners (macOS, Windows).
    testTimeout: 30_000,
  },
})
