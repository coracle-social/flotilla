#!/usr/bin/env node

// Builds the client with source maps and checks every shipped script against package.json's browserslist, exiting 1 when one uses something those browsers lack.
import {execFileSync} from "child_process"
import fs from "fs"
import os from "os"
import path from "path"
import browserslist from "browserslist"
import {ESLint} from "eslint"
import {TraceMap, originalPositionFor} from "@jridgewell/trace-mapping"
import {browserSupport} from "../eslint.config.js"
import {ROOT} from "./imports.mjs"

// The adapter copies this directory into its output unchanged, and the source maps resolve from here.
const CLIENT = path.join(ROOT, ".svelte-kit/output/client")

// AbortSignal.any and globalThis.AbortSignal.any are one feature, and so are Uint8Array.prototype.toHex and bytes.toHex.
const getFeature = name => {
  const parts = name.split(".")

  return /^[\w$]+(\.[\w$]+)+$/.test(name) && !parts.includes("prototype")
    ? parts.slice(-2).join(".")
    : parts.at(-1)
}

const isCondition = node =>
  (node.parent.type === "UnaryExpression" && ["typeof", "!"].includes(node.parent.operator)) ||
  (["IfStatement", "ConditionalExpression"].includes(node.parent.type) &&
    node.parent.test === node) ||
  (node.parent.type === "LogicalExpression" && node.parent.left === node)

// Reports each feature a module tests for, as in `typeof Uint8Array.fromHex == "function"`, which is taken to guard its uses of it.
const featureTest = {
  create: context => ({
    MemberExpression: node => {
      const outer = node.parent.type === "ChainExpression" ? node.parent : node

      if (!node.computed && isCondition(outer)) {
        context.report({node, message: getFeature(context.sourceCode.getText(node))})
      }
    },
    "UnaryExpression[operator='typeof'] > Identifier": node => {
      context.report({node, message: node.name})
    },
    "BinaryExpression[operator='in'][left.type='Literal']": node => {
      const object = context.sourceCode.getText(node.right)

      context.report({node, message: getFeature(`${object}.${node.left.value}`)})
    },
  }),
}

const build = () => {
  const pages = fs.mkdtempSync(path.join(os.tmpdir(), "flotilla-compat-"))

  console.log("Building the client with source maps")

  try {
    execFileSync("npx", ["vite", "build", "--sourcemap", "hidden", "--logLevel", "error"], {
      cwd: ROOT,
      stdio: "inherit",
      env: {...process.env, FLOTILLA_BUILD_DIR: pages},
    })
  } finally {
    fs.rmSync(pages, {recursive: true, force: true})
  }
}

const lint = () => {
  const eslint = new ESLint({
    cwd: CLIENT,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ["**/*.js"],
        languageOptions: {ecmaVersion: "latest", sourceType: "module"},
        linterOptions: {noInlineConfig: true, reportUnusedDisableDirectives: "off"},
        plugins: {...browserSupport.plugins, compat: {rules: {"feature-test": featureTest}}},
        rules: {...browserSupport.rules, "compat/feature-test": "warn"},
      },
    ],
  })

  return eslint.lintFiles(["**/*.js"])
}

// A dependency is named by its directory under node_modules, and anything else by the nearest package.json.
const getPackage = source => {
  const match = source.match(
    /node_modules\/(?:\.pnpm\/[^/]+?@([^_/@]+)[^/]*\/node_modules\/)?((?:@[^/]+\/)?[^/]+)\/(.*)$/,
  )

  if (match) {
    const [, version, name, file] = match

    return {name: version ? `${name} ${version}` : name, file}
  }

  for (let dir = path.dirname(source); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    const manifest = path.join(dir, "package.json")

    if (fs.existsSync(manifest)) {
      return {
        name: JSON.parse(fs.readFileSync(manifest, "utf8")).name,
        file: path.relative(dir, source),
      }
    }
  }

  return {name: source, file: source}
}

// Each message moves to the source its chunk was built from, or stays on the chunk when there's no map.
const locate = result => {
  const output = path.relative(CLIENT, result.filePath)
  const mapFile = `${result.filePath}.map`
  const map = fs.existsSync(mapFile) && new TraceMap(fs.readFileSync(mapFile, "utf8"), mapFile)

  return message => {
    const original =
      map && originalPositionFor(map, {line: message.line, column: message.column - 1})

    if (original?.source) {
      const {name, file} = getPackage(original.source)

      return {source: original.source, name, at: `${file}:${original.line}`}
    }

    return {source: output, name: `${output} (no source map)`, at: `line ${message.line}`}
  }
}

const compareVersions = (a, b) => {
  const [x, y] = [a, b].map(version => version.split(".").map(Number))

  return x[0] - y[0] || (x[1] ?? 0) - (y[1] ?? 0)
}

// Xcode can't read browserslist, so its deployment target is held to the oldest iOS listed there.
const checkDeploymentTarget = () => {
  const [floor] = browserslist(undefined, {path: ROOT})
    .filter(name => name.startsWith("ios_saf "))
    .map(name => name.slice("ios_saf ".length).split("-")[0])
    .sort(compareVersions)
  const project = fs.readFileSync(path.join(ROOT, "ios/App/App.xcodeproj/project.pbxproj"), "utf8")
  const [older] = [...project.matchAll(/IPHONEOS_DEPLOYMENT_TARGET = ([\d.]+);/g)]
    .map(match => match[1])
    .filter(target => compareVersions(target, floor) < 0)

  if (older) {
    return `ios/App/App.xcodeproj installs on iOS ${older}, but package.json's browserslist starts at iOS ${floor}`
  }
}

const groupByPackage = uses =>
  [...Map.groupBy(uses, use => use.name)].sort(([a], [b]) => a.localeCompare(b))

const failures = [checkDeploymentTarget()].filter(Boolean)

build()

const tests = new Set()
const uses = []

for (const result of await lint()) {
  const getLocation = locate(result)

  for (const message of result.messages) {
    if (message.fatal) {
      failures.push(`Couldn't parse ${path.relative(CLIENT, result.filePath)}: ${message.message}`)
    } else if (message.ruleId === "compat/feature-test") {
      tests.add(`${getLocation(message).source} ${message.message}`)
    } else {
      const name = message.message.match(/'([\w$.]+)'/)?.[1] ?? ""
      const feature = /^[A-Z]/.test(name) ? name : message.ruleId

      uses.push({feature, key: getFeature(feature), ...getLocation(message)})
    }
  }
}

const isTested = use => tests.has(`${use.source} ${use.key}`)
const tested = uses.filter(isTested)
const untested = uses.filter(use => !isTested(use))

if (tested.length > 0) {
  console.log("\nAllowed, since the module tests for the feature before it uses it:")

  for (const [name, packageUses] of groupByPackage(tested)) {
    console.log(`  ${name}: ${[...new Set(packageUses.map(use => use.feature))].join(", ")}`)
  }
}

for (const failure of failures) {
  console.error(`\n${failure}`)
}

if (untested.length > 0) {
  console.error("\nThe bundle uses what some browsers in package.json's browserslist lack:")

  for (const [name, packageUses] of groupByPackage(untested)) {
    console.error(`  ${name}`)

    for (const [feature, featureUses] of Map.groupBy(packageUses, use => use.feature)) {
      console.error(`    ${feature}  ${[...new Set(featureUses.map(use => use.at))].join(", ")}`)
    }
  }

  console.error(
    "\nUpgrade or replace the package, polyfill the feature at startup, or test for it before use.",
  )
}

if (untested.length > 0 || failures.length > 0) {
  process.exit(1)
}

console.log("\nThe bundle uses nothing newer than package.json's browserslist")
