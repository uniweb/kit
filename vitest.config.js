import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    // Node is the default on purpose — several tests assert what happens when
    // there is no `document` (the SSR path). Files needing a DOM opt in with
    // an `@vitest-environment jsdom` docblock.
    environment: 'node',
  },
})
