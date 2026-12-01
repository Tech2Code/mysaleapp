import { describe, expect, it } from "vitest"
import { changedColumns } from "./changed-columns"

describe("changedColumns", () => {
  it("keeps only differing columns", () => {
    expect(changedColumns({ a: "x", b: 2, c: null }, { a: "x", b: 3, c: null })).toEqual({ b: 2 })
  })
  it("treats numeric strings and numbers as equal", () => {
    expect(changedColumns({ fee: 40 }, { fee: "40.00" })).toEqual({})
  })
  it("compares objects/arrays regardless of key order", () => {
    expect(changedColumns({ t: { a: 1, b: 2 }, l: [1, 2] }, { t: { b: 2, a: 1 }, l: [1, 2] })).toEqual({})
    expect(changedColumns({ l: [1, 2] }, { l: [2, 1] })).toEqual({ l: [1, 2] })
  })
  it("counts a missing column as changed and a missing row as all changed", () => {
    expect(changedColumns({ x: 1 }, {})).toEqual({ x: 1 })
    expect(changedColumns({ x: 1 }, null)).toEqual({ x: 1 })
  })
})
