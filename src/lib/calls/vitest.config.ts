import path from "path"
import {defineConfig} from "vitest/config"

export default defineConfig({
  resolve: {
    alias: {"@lib": path.resolve(import.meta.dirname, "..")},
  },
  test: {
    setupFiles: ["__tests__/setup.ts"],
  },
})
