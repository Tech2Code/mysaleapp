import { describe, expect, it } from "vitest"
import { detectImageMime, MAX_IMAGE_UPLOAD_BYTES, validateImageUpload } from "./upload-validation"

const jpegBytes = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])
const pngBytes = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const webpBytes = () =>
  new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20])
const avifBytes = () =>
  new Uint8Array([0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0x00, 0x00, 0x00, 0x00])

describe("server-side binary image upload validation", () => {
  it("detects valid JPEG, PNG, WebP, and AVIF magic bytes", () => {
    expect(detectImageMime(jpegBytes())).toBe("image/jpeg")
    expect(detectImageMime(pngBytes())).toBe("image/png")
    expect(detectImageMime(webpBytes())).toBe("image/webp")
    expect(detectImageMime(avifBytes())).toBe("image/avif")
  })

  it("accepts valid images with matching declared MIME type", () => {
    expect(validateImageUpload(webpBytes(), "image/webp")).toEqual({ ok: true, mime: "image/webp", ext: "webp" })
    expect(validateImageUpload(pngBytes(), "image/png")).toEqual({ ok: true, mime: "image/png", ext: "png" })
    expect(validateImageUpload(jpegBytes(), "image/jpeg")).toEqual({ ok: true, mime: "image/jpeg", ext: "jpg" })
    expect(validateImageUpload(avifBytes(), "image/avif")).toEqual({ ok: true, mime: "image/avif", ext: "avif" })
  })

  it("rejects empty files and files exceeding the size cap", () => {
    expect(validateImageUpload(new Uint8Array(0), "image/webp").ok).toBe(false)
    const big = new Uint8Array(MAX_IMAGE_UPLOAD_BYTES + 1)
    big.set(webpBytes())
    const res = validateImageUpload(big, "image/webp")
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain("5 MB")
  })

  it("rejects disguised SVG/HTML/script files even when declared as image/webp", () => {
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>")
    const html = new TextEncoder().encode("<!doctype html><script>alert(1)</script>")
    expect(validateImageUpload(svg, "image/webp").ok).toBe(false)
    expect(validateImageUpload(html, "image/png").ok).toBe(false)
  })

  it("rejects mismatched declared MIME vs actual binary header", () => {
    const res = validateImageUpload(pngBytes(), "image/webp")
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain("do not match")
  })
})
