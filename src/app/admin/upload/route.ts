import { randomUUID } from "node:crypto"
import { NextResponse } from "next/server"
import { assertAdmin } from "@/features/auth/guards"
import { BRAND_LOGO_FOLDER } from "@/features/settings/logo"
import { getServerSupabase } from "@/lib/supabase/server"
import { MAX_IMAGE_UPLOAD_BYTES, validateImageUpload } from "@/lib/upload-validation"

const BUCKET = "product-images"
const ALLOWED_FOLDERS = new Set(["products", BRAND_LOGO_FOLDER])

function sameHost(origin: string, host: string): boolean {
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

/**
 * Authenticated admin image upload endpoint (`POST /admin/upload`).
 * Enforces same-origin, admin RBAC, 5 MB hard size cap, and binary magic-byte inspection
 * before writing to Supabase Storage so disguised or oversized files are rejected server-side.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin")
  const host = request.headers.get("host")
  if (!origin || !host || !sameHost(origin, host)) {
    return NextResponse.json({ ok: false, error: "Not authorised" }, { status: 403, headers: { "Cache-Control": "no-store" } })
  }

  const auth = await assertAdmin()
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: 401, headers: { "Cache-Control": "no-store" } })
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0")
  if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_UPLOAD_BYTES + 65_536) {
    return NextResponse.json({ ok: false, error: "File exceeds the 5 MB limit." }, { status: 413, headers: { "Cache-Control": "no-store" } })
  }

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid upload payload." }, { status: 400, headers: { "Cache-Control": "no-store" } })
  }

  const folderRaw = form.get("folder")
  const folder = typeof folderRaw === "string" && ALLOWED_FOLDERS.has(folderRaw) ? folderRaw : null
  if (!folder) {
    return NextResponse.json({ ok: false, error: "Invalid upload folder." }, { status: 400, headers: { "Cache-Control": "no-store" } })
  }

  const file = form.get("file")
  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, error: "Missing image file." }, { status: 400, headers: { "Cache-Control": "no-store" } })
  }

  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return NextResponse.json({ ok: false, error: "File exceeds the 5 MB limit." }, { status: 413, headers: { "Cache-Control": "no-store" } })
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  const checked = validateImageUpload(bytes, file.type, MAX_IMAGE_UPLOAD_BYTES)
  if (!checked.ok) {
    return NextResponse.json({ ok: false, error: checked.error }, { status: 400, headers: { "Cache-Control": "no-store" } })
  }

  // Brand logo/favicon DB constraints expect `.webp` under `brand/`.
  if (folder === BRAND_LOGO_FOLDER && checked.mime !== "image/webp") {
    return NextResponse.json(
      { ok: false, error: "Brand assets must be uploaded in WebP format." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    )
  }

  const path = `${folder}/${randomUUID()}.${checked.ext}`
  const supabase = await getServerSupabase()
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, {
    contentType: checked.mime,
    cacheControl: "31536000",
  })

  if (error) {
    console.error(`[admin-upload] storage upload failed: ${error.message}`)
    return NextResponse.json({ ok: false, error: "Could not upload image. Please try again." }, { status: 500, headers: { "Cache-Control": "no-store" } })
  }

  const publicUrl = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
  return NextResponse.json({ ok: true, path, publicUrl }, { status: 200, headers: { "Cache-Control": "no-store" } })
}
