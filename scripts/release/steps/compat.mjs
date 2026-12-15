import {root} from "../lib/context.mjs"
import {run} from "../lib/shell.mjs"

export default {
  name: "compat",
  title: "Check the bundle against the browsers package.json supports",
  run: () => run("node", ["scripts/compat.mjs"], {cwd: root}),
}
