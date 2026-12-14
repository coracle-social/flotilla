import {build} from "vite"
import type {TestProject} from "vitest/node"

declare module "vitest" {
  export interface ProvidedContext {
    bundle: string
  }
}

// Bundles the test page once for every browser test, which loads it into a blank page and so needs no server.
export default async (project: TestProject) => {
  let bundle = ""

  await build({
    configFile: false,
    root: import.meta.dirname,
    logLevel: "warn",
    build: {
      write: false,
      minify: false,
      lib: {entry: "page.ts", formats: ["iife"], name: "editorTest"},
    },
    plugins: [
      {
        name: "capture",
        generateBundle: (options, output) => {
          for (const file of Object.values(output)) {
            if (file.type === "chunk") {
              bundle = file.code
            }
          }
        },
      },
    ],
  })

  project.provide("bundle", bundle)
}
