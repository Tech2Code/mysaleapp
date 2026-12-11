/**
 * Server-side binary image upload validation (size cap + magic-byte inspection).
 * Prevents spoofed Content-Type headers (e.g., HTML/SVG/scripts renamed as .webp).
 */

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024 // 5 MB (matches Supabase Storage bucket limit)

export type ValidImageMime = "image/jpeg" | "image/png" | "image/webp" | "image/avif"

const EXT_BY_MIME: Record<ValidImageMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
}

const ASCII = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.slice(start, end))

/** Inspects actual binary file header bytes (magic numbers) to detect the true image format. */
export function detectImageMime(bytes: Uint8Array): ValidImageMime | null {
  if (bytes.byteLength < 12) return null

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg"
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png"
  }

  // WebP: "RIFF" <4 bytes> "WEBP"
  if (ASCII(bytes, 0, 4) === "RIFF" && ASCII(bytes, 8, 12) === "WEBP") {
    return "image/webp"
  }

  // AVIF (ISO BMFF): <4 bytes size> "ftyp" <brand: "avif" | "avis" | "mif1">
  if (ASCII(bytes, 4, 8) === "ftyp") {
    const majorBrand = ASCII(bytes, 8, 12)
    if (majorBrand === "avif" || majorBrand === "avis") return "image/avif"
    if (majorBrand === "mif1" && bytes.byteLength >= 24) {
      const compat = ASCII(bytes, 16, Math.min(bytes.byteLength, 32))
      if (compat.includes("avif") || compat.includes("avis")) return "image/avif"
    }
  }

  return null
}

export type UploadValidationResult =
  | { ok: true; mime: ValidImageMime; ext: string }
  | { ok: false; error: string }

export function validateImageUpload(
  bytes: Uint8Array,
  declaredMime?: string | null,
  maxBytes = MAX_IMAGE_UPLOAD_BYTES
): UploadValidationResult {
  if (bytes.byteLength === 0) {
    return { ok: false, error: "File is empty." }
  }
  if (bytes.byteLength > maxBytes) {
    const mb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10
    return { ok: false, error: `File exceeds the ${mb} MB limit.` }
  }

  const detected = detectImageMime(bytes)
  if (!detected) {
    return { ok: false, error: "Unsupported or corrupted image file. Only JPG, PNG, WebP, or AVIF images are allowed." }
  }

  const cleanDeclared = declaredMime?.trim().toLowerCase()
  if (cleanDeclared && cleanDeclared !== "application/octet-stream" && cleanDeclared !== detected) {
    return { ok: false, error: "File contents do not match its declared image type." }
  }

  return { ok: true, mime: detected, ext: EXT_BY_MIME[detected] }
}
