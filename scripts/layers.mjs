#!/usr/bin/env node

// Checks that imports follow the dependency graph in AGENTS.md, and exits 1 when one doesn't.
import fs from "fs"
import path from "path"
import ts from "typescript"
import {ROOT, getScript, resolveImport} from "./imports.mjs"

// Highest first; a module may import its own layer and the layers below it.
const LAYERS = [
  ["routes", "src/routes/"],
  ["components", "src/app/components/"],
  ["shell", "src/app/shell/"],
  ["areas", "src/app/areas/"],
  ["tools", "src/app/tools/"],
  ["navigation", "src/app/navigation/"],
  ["core", "src/app/core/"],
  ["lib", "src/lib/"],
]

// registerAll calls every layer's registerX, so it imports from all of them.
const COMPOSITION_ROOTS = new Set(["src/app/index.ts"])

const walk = dir =>
  fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const file = path.join(dir, entry.name)

    if (entry.isDirectory()) {
      return walk(file)
    }

    return /\.(ts|js|svelte)$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [file] : []
  })

const getLayer = file => LAYERS.findIndex(([, prefix]) => file.startsWith(prefix))

// An area is a directory under areas/, or a single file there such as areas/bookmarks.ts.
const getArea = file =>
  file.startsWith("src/app/areas/") ? file.split("/")[3].replace(/\.ts$/, "") : undefined

// lib/editor is written as a library that will move to welshman, so it imports only its own files and the app reaches it through its index.
const EDITOR = "src/lib/editor/"

// The packages the welshman package would depend on, and the ones its tests run with.
const EDITOR_PACKAGES = new Set([
  "@welshman/content",
  "@welshman/lib",
  "@welshman/store",
  "@welshman/util",
  "nostr-tools",
])

const EDITOR_TEST_PACKAGES = new Set(["vitest", "@playwright/test", "vite"])

const isEditorTest = file =>
  file.startsWith(EDITOR + "__tests__/") || file === EDITOR + "vitest.config.ts"

// Code below components returns its result and leaves dialogs, toasts and navigation to its caller.
const HEADLESS_LAYERS = new Set(["shell", "areas", "tools", "core"])

const UI = new Set([
  "$app/navigation",
  "src/app/navigation/dialogs.ts",
  "src/app/navigation/navigate.ts",
  "src/app/navigation/overlays.ts",
  "src/app/navigation/toast.ts",
])

const checkUi = (from, to) => {
  const [fromName] = LAYERS[getLayer(from)] ?? []

  if (HEADLESS_LAYERS.has(fromName) && UI.has(to)) {
    return `${fromName} imports UI, which AGENTS.md leaves to components and flows`
  }
}

// The resolver only finds files in the repository, so a package is checked by its name.
const checkPackage = (from, specifier) => {
  const parts = specifier.split("/")
  const name = parts.slice(0, specifier.startsWith("@") ? 2 : 1).join("/")
  const isAllowed =
    EDITOR_PACKAGES.has(name) || (isEditorTest(from) && EDITOR_TEST_PACKAGES.has(name))

  if (from.startsWith(EDITOR) && !specifier.startsWith(".") && !isAllowed) {
    return `lib/editor imports ${name}, which isn't on its list of packages`
  }

  return checkUi(from, specifier)
}

const checkImport = (from, to) => {
  if (from.startsWith(EDITOR) && !to.startsWith(EDITOR)) {
    return "lib/editor imports outside itself"
  }

  if (!from.startsWith(EDITOR) && to.startsWith(EDITOR) && to !== EDITOR + "index.ts") {
    return "a file inside lib/editor is imported directly, not through its index"
  }

  const fromLayer = getLayer(from)
  const toLayer = getLayer(to)

  if (fromLayer === -1 || toLayer === -1) {
    return
  }

  const [fromName] = LAYERS[fromLayer]
  const [toName] = LAYERS[toLayer]

  if (toLayer < fromLayer) {
    return `${fromName} imports ${toName}`
  }

  if (getArea(from) && getArea(to) && getArea(from) !== getArea(to)) {
    return "an area imports another area"
  }

  if (toName === "components" && fromName !== "components" && fromName !== "routes") {
    return `${fromName} imports a component`
  }

  return checkUi(from, to)
}

const violations = []

for (const file of walk(path.join(ROOT, "src"))) {
  const from = path.relative(ROOT, file)

  if (!COMPOSITION_ROOTS.has(from)) {
    const {importedFiles} = ts.preProcessFile(getScript(file), true, true)

    for (const {fileName} of importedFiles) {
      const target = resolveImport(file, fileName)
      const to = target ? path.relative(ROOT, target) : fileName
      const reason = target ? checkImport(from, to) : checkPackage(from, fileName)

      if (reason) {
        violations.push(`${from} -> ${to} (${reason})`)
      }
    }
  }
}

if (violations.length > 0) {
  console.error(`${violations.length} imports break the layering described in AGENTS.md:\n`)
  console.error(violations.join("\n"))
  process.exit(1)
}

console.log("Layering: no violations")
