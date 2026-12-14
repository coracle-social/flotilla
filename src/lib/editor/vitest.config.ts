import {defineConfig} from "vitest/config"

export default defineConfig({
  test: {
    globalSetup: ["__tests__/browser/setup.ts"],
    // A CDP endpoint from EDITOR_TEST_CDP serves one connection at a time, and each browser test file opens one.
    fileParallelism: false,
  },
})
