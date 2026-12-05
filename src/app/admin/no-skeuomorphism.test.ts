import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const root = process.cwd()
const read = (p: string) => readFileSync(join(root, p), "utf8")
const cssIn = (dir: string, suffix: string) =>
  readdirSync(join(root, dir)).filter((f) => f.endsWith(suffix)).map((f) => ({ name: f, css: read(`${dir}/${f}`) }))

describe("admin looks like the storefront (no skeuomorphic skin)", () => {
  it("admin-skeuo.css does not exist", () => {
    expect(existsSync(join(root, "src/app/admin/admin-skeuo.css"))).toBe(false)
  })

  it("admin layout imports no skeuo stylesheet", () => {
    expect(read("src/app/admin/layout.tsx")).not.toMatch(/skeuo/i)
  })

  it("admin shadow tokens carry no embossed highlight", () => {
    const lines = read("src/styles/theme.css").split(/\r?\n/).filter((l) => /--admin-shadow-/.test(l))
    expect(lines.length).toBeGreaterThan(0)
    for (const l of lines) expect(l).not.toMatch(/inset 0 1px 0/)
  })

  it("admin css has no text-shadow and no :root:has(admin-layout) skin rules", () => {
    const files = [...cssIn("src/app/admin", ".css"), ...cssIn("src/components/admin", ".module.css")]
    for (const { name, css } of files) {
      expect(css, name).not.toMatch(/text-shadow/)
      expect(css, name).not.toMatch(/:root:has\(\[data-slot="admin-layout"\]\)[^{]*\{[^}]*(gradient|inset)/)
    }
  })
})
