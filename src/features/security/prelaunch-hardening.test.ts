import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  assertAdmin: vi.fn(),
  upload: vi.fn(),
  getPublicUrl: vi.fn(),
}))

vi.mock("@/features/auth/guards", () => ({
  assertAdmin: mocks.assertAdmin,
}))

vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: async () => ({
    storage: {
      from: () => ({
        upload: mocks.upload,
        getPublicUrl: mocks.getPublicUrl,
      }),
    },
  }),
}))

import { POST as uploadPost } from "@/app/admin/upload/route"
import { validatePromoSchema } from "@/features/orders/schema"
import { productSchema } from "@/features/products/schema"
import { storeSettingsSchema } from "@/features/settings/schema"
import { authCookieOptions } from "@/lib/supabase/config"
import { LIMITS } from "@/lib/validation"

const validWebp = () =>
  new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20])

describe("pre-launch hardening checks", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.assertAdmin.mockResolvedValue({ ok: true, user: { id: "admin-1" } })
    mocks.upload.mockResolvedValue({ error: null })
    mocks.getPublicUrl.mockImplementation((path: string) => ({
      data: { publicUrl: `https://example.supabase.co/storage/v1/object/public/product-images/${path}` },
    }))
  })

  it("enforces authCookieOptions secure flag structure for customer and admin areas", () => {
    const cust = authCookieOptions("customer")
    const admin = authCookieOptions("admin")
    expect(typeof cust.secure).toBe("boolean")
    expect(cust.name).toBeUndefined()
    expect(typeof admin.secure).toBe("boolean")
    expect(admin.name).toMatch(/^sb-.*-admin-auth-token$/)
  })

  it("caps validatePromoSchema subtotal at LIMITS.paymentAmount.max", () => {
    expect(validatePromoSchema.safeParse({ code: "SAVE10", subtotal: 500 }).success).toBe(true)
    expect(validatePromoSchema.safeParse({ code: "SAVE10", subtotal: LIMITS.paymentAmount.max + 1 }).success).toBe(false)
    expect(validatePromoSchema.safeParse({ code: "SAVE10", subtotal: -10 }).success).toBe(false)
  })

  it("caps storeSettingsSchema optional gstin, phone, and themeCustom lengths even when toggles are off", () => {
    const base = {
      shopName: "BixiBay",
      tagline: "Handmade gifts",
      description: "Curated handmade gifts and decor for every occasion.",
      keywords: "gifts, decor",
      announcement: null,
      highlightLine: null,
      heroBadge: null,
      heroHeadline: null,
      priceNote: null,
      gstRegistered: false,
      gstin: "X".repeat(100),
      gstRate: 0,
      legalName: null,
      businessAddress: null,
      whatsappNumber: "9876543210",
      phoneSameAsWhatsapp: true,
      email: null,
      phone: "9".repeat(100),
      city: null,
      region: null,
      pincode: null,
      instagramUrl: null,
      facebookUrl: null,
      orderCodePrefix: "KK",
      unpaidOrderExpiryHours: 24,
      returnWindowDays: 7,
      deliveryFee: 50,
      freeDeliveryAbove: 999,
      fragileFee: 0,
      oversizedFee: 0,
      freeWeightGrams: 500,
      extraWeightFeePerKg: 0,
      paymentMode: "manual_upi",
      paymentGateway: "razorpay",
      upiId: null,
      upiPayeeName: null,
      themePreset: "terracotta",
      themeCustom: { primary: "#".repeat(40), background: "#ffffff", foreground: "#111111" },
      logoUrl: null,
      faviconUrl: null,
    }
    const res = storeSettingsSchema.safeParse(base)
    expect(res.success).toBe(false)
  })

  it("caps variant option attribute count in productSchema", () => {
    const tooManyOptions = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`Key${i}`, `Val${i}`]))
    const res = productSchema.safeParse({
      name: "Clay Vase",
      slug: "clay-vase",
      description: "Handmade vase",
      price: 499,
      compareAtPrice: null,
      images: [],
      categoryId: null,
      stock: 5,
      weightGrams: 200,
      isFragile: false,
      isOversized: false,
      returnWindowDays: null,
      isFeatured: false,
      isActive: true,
      highlights: [],
      specs: [],
      variants: [
        {
          id: "v1",
          label: "Default",
          options: tooManyOptions,
          price: 499,
          stock: 5,
        },
      ],
    })
    expect(res.success).toBe(false)
  })

  it("POST /admin/upload blocks foreign origins, unauthenticated users, and spoofed files", async () => {
    const mkReq = (file: File, folder = "products", headers: Record<string, string> = { origin: "http://localhost:3000", host: "localhost:3000" }) => {
      const form = new FormData()
      form.append("folder", folder)
      form.append("file", file)
      return new Request("http://localhost:3000/admin/upload", { method: "POST", body: form, headers })
    }

    // Foreign origin -> 403
    const foreign = await uploadPost(
      mkReq(new File([validWebp()], "a.webp", { type: "image/webp" }), "products", { origin: "https://evil.com", host: "localhost:3000" })
    )
    expect(foreign.status).toBe(403)

    // Unauthenticated -> 401
    mocks.assertAdmin.mockResolvedValueOnce({ ok: false, error: "Not authorised" })
    const unauth = await uploadPost(mkReq(new File([validWebp()], "a.webp", { type: "image/webp" })))
    expect(unauth.status).toBe(401)

    // Disguised HTML with image/webp MIME -> 400
    const spoofed = await uploadPost(mkReq(new File(["<html><script>alert(1)</script></html>"], "x.webp", { type: "image/webp" })))
    expect(spoofed.status).toBe(400)
    expect(mocks.upload).not.toHaveBeenCalled()

    // Valid WebP -> 200
    const ok = await uploadPost(mkReq(new File([validWebp()], "a.webp", { type: "image/webp" }), "products"))
    expect(ok.status).toBe(200)
    const json = (await ok.json()) as { ok: boolean; path: string; publicUrl: string }
    expect(json.ok).toBe(true)
    expect(json.path).toMatch(/^products\/.*\.webp$/)
    expect(mocks.upload).toHaveBeenCalledOnce()
  })
})
