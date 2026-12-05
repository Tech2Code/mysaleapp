import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { describe, expect, it } from "vitest"

const src = join(process.cwd(), "src")
const walk = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]))
const classesIn = (css: string) => new Set([...css.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]))

describe("CSS module classes used in TSX are defined", () => {
  it("every styles.x (and pdpStyles.x) has a rule in its .module.css", () => {
    const missing: string[] = []
    for (const f of walk(src).filter((p) => /\.tsx$/.test(p))) {
      const code = readFileSync(f, "utf8")
      for (const m of code.matchAll(/import\s+(\w+)\s+from\s+"((?:\.{1,2}\/|@\/)[^"]+\.module\.css)"/g)) {
        const css = m[2].startsWith("@/") ? join(src, m[2].slice(2)) : resolve(dirname(f), m[2])
        if (!existsSync(css)) { missing.push(`${f}: missing ${m[2]}`); continue }
        const defined = classesIn(readFileSync(css, "utf8"))
        for (const u of new Set([...code.matchAll(new RegExp(`\b${m[1]}\.([A-Za-z_]\w*)`, "g"))].map((x) => x[1])))
          if (!defined.has(u)) missing.push(`${f.replace(src, "")}: ${m[1]}.${u}`)
      }
    }
    // product-actions receives the product-detail module as a prop (pdpStyles)
    const pdp = classesIn(readFileSync(join(src, "components/store/product-detail.module.css"), "utf8"))
    const actions = readFileSync(join(src, "components/store/product-actions.tsx"), "utf8")
    for (const u of new Set([...actions.matchAll(/\bpdpStyles\.(\w+)/g)].map((x) => x[1]))) if (!pdp.has(u)) missing.push(`pdpStyles.${u}`)
    expect(missing).toEqual([])
  })
})
