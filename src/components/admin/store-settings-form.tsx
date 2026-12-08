"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import {
  BadgePercentIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  GlobeIcon,
  ImageIcon,
  IndianRupeeIcon,
  MailIcon,
  PaletteIcon,
  PhoneIcon,
  ReceiptIcon,
  ShoppingCartIcon,
  StoreIcon,
  TicketPercentIcon,
  TruckIcon,
  type LucideIcon,
} from "lucide-react"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react"
import { Controller, useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"
import { FormSelectField, SwitchField, TextAreaField, TextField } from "@/components/form"
import { usePincodeLookup } from "@/components/shared/use-pincode-lookup"
import { Button } from "@/components/ui/button"
import { useFormDraft } from "@/hooks/use-form-draft"
import { DraftBanner } from "./draft-banner"
import { BrandPreview } from "./brand-preview"
import { ImageUploader } from "./image-uploader"
import { siteConfig } from "@/config/site"
import { DEFAULT_EMAIL_SETTINGS, type EmailSettingsPublic } from "@/features/email/schema"
import { matchState, STATE_OPTIONS } from "@/features/location/states"
import { saveStoreSettings } from "@/features/settings/actions"
import { DEFAULT_SETTINGS } from "@/features/settings/defaults"
import {
  DEFAULT_CUSTOM_THEME,
  THEME_PRESETS,
  buildCustomThemeCss,
  type CustomThemeColors,
  type ThemePresetId,
} from "@/features/settings/theme"
import { EmailSettingsCard } from "./email-settings-card"
import { PromoCodeManager } from "./promo-code-manager"
import { ThemeSettingsSection } from "./theme-settings-section"
import {
  storeSettingsSchema,
  type StoreSettingsInput,
  type StoreSettingsValues,
} from "@/features/settings/schema"
import type { PromoCode, StoreSettings } from "@/features/settings/types"
import { PAYMENT_GATEWAY_LABEL, PAYMENT_GATEWAY_PROVIDERS, type PaymentGatewayProvider } from "@/features/orders/types"
import { formatWeightGrams } from "@/features/orders/pricing"
import { formatPrice } from "@/lib/format"
import { cn } from "@/lib/utils"
import { StickySaveBar } from "./sticky-save-bar"
import { LIMITS } from "@/lib/validation"
import { useBlockWhile } from "@/components/shared/busy-overlay"
import { useSectionNav } from "@/hooks/use-section-nav"
import { useToastAfter } from "@/hooks/use-toast-after"
import styles from "./admin-views.module.css"

function hasDirtyValue(val: unknown): boolean {
  if (val === true) return true
  if (Array.isArray(val)) return val.some(hasDirtyValue)
  if (val && typeof val === "object") return Object.values(val).some(hasDirtyValue)
  return false
}

function hasDirty(dirtyFields: Record<string, unknown>, ...keys: (keyof StoreSettingsInput)[]): boolean {
  return keys.some((k) => hasDirtyValue(dirtyFields[k]))
}

function Card({
  title,
  description,
  icon: Icon,
  dirty = false,
  children,
}: {
  title: string
  description: string
  icon?: LucideIcon
  dirty?: boolean
  children: ReactNode
}) {
  return (
    <section

      className={cn("adminCard", styles.sectionCard, styles.settingsCard, dirty && styles.sectionCardDirty)}
    >
      <div

        className={cn(styles.sectionHeader, dirty && styles.sectionHeaderDirty)}
      >
        <div className={styles.sectionHeaderLeft}>
          {Icon && (
            <span
              className={cn(styles.sectionIconBox, dirty && styles.sectionIconBoxDirty)}
            >
              <Icon className={styles.iconMd} aria-hidden />
            </span>
          )}
          <div className={styles.sectionTitleGroup}>
            <h2 className={styles.sectionTitle}>
              {title}
            </h2>
            <p className={styles.sectionDesc}>
              {description}
            </p>
          </div>
        </div>
        {dirty && (
          <span className={styles.editedPill}>
            <span className={styles.editedDot} aria-hidden />
            Edited
          </span>
        )}
      </div>
      <div className={styles.sectionBody}>
        {children}
      </div>
    </section>
  )
}

function toFormValues(s: StoreSettings): StoreSettingsInput {
  return {
    shopName: s.shopName,
    tagline: s.tagline,
    description: s.description,
    keywords: s.keywords.join(", "),
    announcement: s.announcement ?? "",
    highlightLine: s.highlightLine,
    heroBadge: s.heroBadge,
    priceNote: s.priceNote ?? "",
    gstRegistered: s.gstRegistered,
    gstin: s.gstin ?? "",
    gstRate: s.gstRate,
    legalName: s.legalName ?? "",
    businessAddress: s.businessAddress ?? "",
    whatsappNumber: s.whatsappNumber,
    phoneSameAsWhatsapp: s.phoneSameAsWhatsapp,
    email: s.email ?? "",
    // when the numbers are the same the saved calling number is not used, so show an empty field
    phone: s.phoneSameAsWhatsapp ? "" : (s.phone ?? ""),
    city: s.city ?? "",
    region: s.region ? (matchState(s.region) ?? s.region) : "",
    pincode: s.pincode ?? "",
    instagramUrl: s.instagramUrl ?? "",
    facebookUrl: s.facebookUrl ?? "",
    orderCodePrefix: s.orderCodePrefix,
    unpaidOrderExpiryHours: s.unpaidOrderExpiryHours,
    returnWindowDays: s.returnWindowDays,
    deliveryFee: s.deliveryFee,
    freeDeliveryAbove: s.freeDeliveryAbove,
    fragileFee: s.fragileFee,
    oversizedFee: s.oversizedFee,
    freeWeightGrams: s.freeWeightGrams,
    extraWeightFeePerKg: s.extraWeightFeePerKg,
    paymentMode: s.paymentMode,
    paymentGateway: s.paymentGateway,
    upiId: s.upiId ?? "",
    upiPayeeName: s.upiPayeeName ?? "",
    themePreset: s.themePreset,
    themeCustom: s.themeCustom ?? DEFAULT_CUSTOM_THEME,
    logoUrl: s.logoUrl ?? "",
    faviconUrl: s.faviconUrl ?? "",
  }
}

const PAYMENT_MODE_OPTIONS = [
  { value: "manual_upi", label: "Direct UPI (₹0 fee · manual UTR verification)" },
  { value: "gateway", label: "Payment Gateway (Auto-verified online checkout)" },
]

const PAYMENT_GATEWAY_OPTIONS = PAYMENT_GATEWAY_PROVIDERS.map((p) => ({
  value: p,
  label: PAYMENT_GATEWAY_LABEL[p],
}))

type StoreFormSectionId = "store" | "appearance" | "contact" | "seo" | "payments" | "shipping"
type SettingsSectionId = StoreFormSectionId | "promos" | "email"

const FIELD_TO_SECTION: Record<keyof StoreSettingsInput, StoreFormSectionId> = {
  shopName: "store",
  tagline: "store",
  description: "store",
  announcement: "store",
  highlightLine: "store",
  heroBadge: "store",
  instagramUrl: "store",
  facebookUrl: "store",
  themePreset: "appearance",
  themeCustom: "appearance",
  logoUrl: "appearance",
  faviconUrl: "appearance",
  keywords: "seo",
  whatsappNumber: "contact",
  phoneSameAsWhatsapp: "contact",
  phone: "contact",
  email: "contact",
  city: "contact",
  region: "contact",
  pincode: "contact",
  paymentMode: "payments",
  paymentGateway: "payments",
  upiId: "payments",
  upiPayeeName: "payments",
  gstRegistered: "payments",
  gstRate: "payments",
  gstin: "payments",
  priceNote: "payments",
  legalName: "payments",
  businessAddress: "payments",
  deliveryFee: "shipping",
  freeDeliveryAbove: "shipping",
  fragileFee: "shipping",
  oversizedFee: "shipping",
  freeWeightGrams: "shipping",
  extraWeightFeePerKg: "shipping",
  orderCodePrefix: "shipping",
  unpaidOrderExpiryHours: "shipping",
  returnWindowDays: "shipping",
}

const STORE_FORM_SECTIONS: ReadonlySet<SettingsSectionId> = new Set([
  "store",
  "appearance",
  "contact",
  "seo",
  "payments",
  "shipping",
])

const SETTINGS_SECTION_IDS = [
  "store",
  "appearance",
  "contact",
  "seo",
  "payments",
  "shipping",
  "promos",
  "email",
] as const satisfies readonly SettingsSectionId[]

/**
 * Organised Settings Hub: sticky left navigation on desktop (Shopify/Stripe style)
 * and native drill-down Settings list on mobile, keeping all Store Settings tabs
 * inside one mounted form so switching sections never loses unsaved edits.
 */
export function StoreSettingsWorkspace({
  settings,
  promoCodes = [],
  configuredGateways = [],
  emailSettings = DEFAULT_EMAIL_SETTINGS,
  adminEmail,
  initialSection,
}: {
  settings: StoreSettings
  promoCodes?: PromoCode[]
  configuredGateways?: PaymentGatewayProvider[]
  emailSettings?: EmailSettingsPublic
  adminEmail?: string | null
  /** `?section=` from the URL, read on the server so a refresh renders the same screen. */
  initialSection?: string | null
}) {
  const [visitKey, setVisitKey] = useState(0)
  const [baseline, setBaseline] = useState<StoreSettingsInput>(() => toFormValues(settings))
  const [prevSettings, setPrevSettings] = useState(settings)

  if (settings !== prevSettings) {
    setPrevSettings(settings)
    setBaseline(toFormValues(settings))
  }

  useLayoutEffect(() => {
    return () => {
      setVisitKey((k) => k + 1)
    }
  }, [])

  return (
    <StoreSettingsFormInner
      key={visitKey}
      baseline={baseline}
      onSaved={setBaseline}
      configuredGateways={configuredGateways}
      settings={settings}
      promoCodes={promoCodes}
      emailSettings={emailSettings}
      adminEmail={adminEmail}
      initialSection={initialSection}
    />
  )
}

function StoreSettingsFormInner({
  baseline,
  onSaved,
  configuredGateways,
  settings,
  promoCodes,
  emailSettings,
  adminEmail,
  initialSection,
}: {
  baseline: StoreSettingsInput
  onSaved: (next: StoreSettingsInput) => void
  configuredGateways: PaymentGatewayProvider[]
  settings: StoreSettings
  promoCodes: PromoCode[]
  emailSettings: EmailSettingsPublic
  adminEmail?: string | null
  initialSection?: string | null
}) {
  const router = useRouter()
  const { activeSection, detailOpen, select: selectSection, closeDetail } = useSectionNav(SETTINGS_SECTION_IDS, "store", initialSection)
  const [pending, startTransition] = useTransition()
  useBlockWhile(pending)
  const later = useToastAfter(pending)
  const form = useForm<StoreSettingsInput, unknown, StoreSettingsValues>({
    resolver: zodResolver(storeSettingsSchema),
    defaultValues: baseline,
  })
  const { errors, isDirty, dirtyFields } = form.formState
  // Autosaved draft (every field here is non-secret; email passwords live in EmailSettingsCard, not this form).
  const paneRef = useRef<HTMLDivElement>(null)
  // The logo is left out of drafts: an unsaved upload is deleted when the form is left, so a restored draft would point at a missing file.
  const draftKeys = useMemo(() => (Object.keys(baseline) as (keyof StoreSettingsInput & string)[]).filter((k) => k !== "logoUrl" && k !== "faviconUrl"), [baseline])
  const logoSavedRef = useRef(false)
  const [logoUploading, setLogoUploading] = useState(false)
  const [faviconUploading, setFaviconUploading] = useState(false)
  const draft = useFormDraft({ form, rootRef: paneRef, scope: "store-settings", baseline, keys: draftKeys })
  const df = dirtyFields as Record<string, unknown>
  const shopDirty = hasDirty(df, "shopName", "tagline", "description", "announcement", "highlightLine", "heroBadge")
  const socialDirty = hasDirty(df, "instagramUrl", "facebookUrl")
  const logoNow = useWatch({ control: form.control, name: "logoUrl" })
  const faviconNow = useWatch({ control: form.control, name: "faviconUrl" })
  const logoDirty = hasDirty(df, "logoUrl", "faviconUrl")
  const appearanceDirty = hasDirty(df, "themePreset", "themeCustom") || logoDirty
  const seoDirty = hasDirty(df, "keywords")
  const contactDirty = hasDirty(df, "whatsappNumber", "phoneSameAsWhatsapp", "phone", "email", "city", "region", "pincode")
  const paymentDirty = hasDirty(df, "paymentMode", "paymentGateway", "upiId", "upiPayeeName")
  const taxDirty = hasDirty(df, "gstRegistered", "gstRate", "gstin", "priceNote", "legalName", "businessAddress")
  const deliveryDirty = hasDirty(df, "deliveryFee", "freeDeliveryAbove", "fragileFee", "oversizedFee", "freeWeightGrams", "extraWeightFeePerKg")
  const ordersDirty = hasDirty(df, "orderCodePrefix", "unpaidOrderExpiryHours", "returnWindowDays")

  const sectionDirty: Record<SettingsSectionId, boolean> = {
    store: shopDirty || socialDirty,
    appearance: appearanceDirty,
    contact: contactDirty,
    seo: seoDirty,
    payments: paymentDirty || taxDirty,
    shipping: deliveryDirty || ordersDirty,
    promos: false,
    email: false,
  }
  const firstDirtySection = (["store", "appearance", "contact", "seo", "payments", "shipping"] as StoreFormSectionId[]).find(
    (id) => sectionDirty[id]
  )
  const isStoreFormSection = STORE_FORM_SECTIONS.has(activeSection)
  const activePromoCount = promoCodes.filter((p) => p.isActive).length
  const emailActive =
    emailSettings.enabled &&
    Boolean(emailSettings.gmailUser) &&
    emailSettings.hasAppPassword

  const [fee, freeAbove, fragileFee, oversizedFee, freeWeightGrams, extraWeightFeePerKg, prefix, description, name, phoneSame, gstOn, regionVal, pincodeVal, paymentModeNow, paymentGatewayNow, themePresetNow, themeCustomNow] = useWatch({
    control: form.control,
    name: [
      "deliveryFee",
      "freeDeliveryAbove",
      "fragileFee",
      "oversizedFee",
      "freeWeightGrams",
      "extraWeightFeePerKg",
      "orderCodePrefix",
      "description",
      "shopName",
      "phoneSameAsWhatsapp",
      "gstRegistered",
      "region",
      "pincode",
      "paymentMode",
      "paymentGateway",
      "themePreset",
      "themeCustom",
    ],
  })

  const area = usePincodeLookup({
    pincode: typeof pincodeVal === "string" ? pincodeVal : "",
    overwrite: true,
    getCity: () => String(form.getValues("city") ?? ""),
    setCity: (city) => form.setValue("city", city, { shouldValidate: true, shouldDirty: true }),
    getState: () => String(form.getValues("region") ?? ""),
    setState: (state) => form.setValue("region", state, { shouldValidate: true, shouldDirty: true }),
  })
  const { prime: primeArea } = area
  useEffect(() => {
    if (typeof baseline.pincode === "string" && baseline.pincode) {
      primeArea(baseline.pincode, String(baseline.city ?? ""), String(baseline.region ?? ""))
    }
  }, [baseline.pincode, baseline.city, baseline.region, primeArea])
  const regionStr = typeof regionVal === "string" ? regionVal.trim() : ""
  const stateOptions =
    regionStr && !STATE_OPTIONS.some((o) => o.value === regionStr)
      ? [{ value: regionStr, label: regionStr }, ...STATE_OPTIONS]
      : STATE_OPTIONS

  const feeNum = Number(fee)
  const freeNum = Number(freeAbove)
  const fragileNum = Number(fragileFee)
  const oversizedNum = Number(oversizedFee)
  const freeWeightNum = Number(freeWeightGrams)
  const extraWeightNum = Number(extraWeightFeePerKg)
  const smartExtras = [
    Number.isFinite(fragileNum) && fragileNum > 0 ? `${formatPrice(fragileNum)} fragile packaging (once/order)` : null,
    Number.isFinite(oversizedNum) && oversizedNum > 0 ? `${formatPrice(oversizedNum)} bulky handling (once/order)` : null,
    Number.isFinite(extraWeightNum) && extraWeightNum > 0
      ? `${formatPrice(extraWeightNum)}/kg above ${formatWeightGrams(Number.isFinite(freeWeightNum) ? freeWeightNum : 0)}`
      : null,
  ].filter(Boolean)
  const deliveryPreview =
    Number.isFinite(feeNum) && Number.isFinite(freeNum) && String(fee) !== "" && String(freeAbove) !== ""
      ? [
          freeNum > 0
            ? `Standard delivery: ${formatPrice(feeNum)} (free on orders of ${formatPrice(freeNum)}+).`
            : `Standard delivery: ${formatPrice(feeNum)} on every order.`,
          smartExtras.length > 0 ? `Smart surcharges: ${smartExtras.join(" · ")}.` : "No extra handling or weight surcharges.",
        ].join(" ")
      : null

  const jumpToFirstError = (fieldKeys: string[]) => {
    for (const key of fieldKeys) {
      if (key in FIELD_TO_SECTION) {
        const target = FIELD_TO_SECTION[key as keyof StoreSettingsInput]
        selectSection(target)
        break
      }
    }
  }

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) =>
    void form.handleSubmit(
      (values) => {
        if (logoUploading || faviconUploading) {
          toast.error("Wait for the upload to finish.")
          return
        }
        if (area.error) {
          form.setError("pincode", { message: area.error })
          jumpToFirstError(["pincode"])
          toast.error("Please enter a valid 6-digit Indian pincode.")
          return
        }
        startTransition(async () => {
          const res = await saveStoreSettings(values)
          if (!res.ok) {
            toast.error(res.error)
            const errorKeys = Object.keys(res.fieldErrors ?? {})
            for (const [field, messages] of Object.entries(res.fieldErrors ?? {})) {
              if (messages?.[0] && field in values) form.setError(field as keyof StoreSettingsInput, { message: messages[0] })
            }
            if (errorKeys.length > 0) jumpToFirstError(errorKeys)
            return
          }
          later(() => toast.success("Settings saved. Your website is updated."))
          // keep exactly what was saved (normalised phone number, upper-case prefix…) as the new baseline
          const nextBaseline: StoreSettingsInput = {
            shopName: values.shopName,
            tagline: values.tagline,
            description: values.description,
            keywords: values.keywords,
            announcement: values.announcement ?? "",
            highlightLine: values.highlightLine ?? DEFAULT_SETTINGS.highlightLine,
            heroBadge: values.heroBadge ?? DEFAULT_SETTINGS.heroBadge,
            priceNote: values.priceNote ?? "",
            gstRegistered: values.gstRegistered,
            gstin: values.gstin ?? "",
            gstRate: values.gstRate,
            legalName: values.legalName ?? "",
            businessAddress: values.businessAddress ?? "",
            whatsappNumber: values.whatsappNumber,
            phoneSameAsWhatsapp: values.phoneSameAsWhatsapp,
            email: values.email ?? "",
            phone: values.phoneSameAsWhatsapp ? "" : (values.phone ?? ""),
            city: values.city ?? "",
            region: values.region ?? "",
            pincode: values.pincode ?? "",
            instagramUrl: values.instagramUrl ?? "",
            facebookUrl: values.facebookUrl ?? "",
            orderCodePrefix: values.orderCodePrefix,
            unpaidOrderExpiryHours: values.unpaidOrderExpiryHours,
            returnWindowDays: values.returnWindowDays,
            deliveryFee: values.deliveryFee,
            freeDeliveryAbove: values.freeDeliveryAbove,
            fragileFee: values.fragileFee,
            oversizedFee: values.oversizedFee,
            freeWeightGrams: values.freeWeightGrams,
            extraWeightFeePerKg: values.extraWeightFeePerKg,
            paymentMode: values.paymentMode,
            paymentGateway: values.paymentGateway,
            upiId: values.upiId ?? "",
            upiPayeeName: values.upiPayeeName ?? "",
            themePreset: values.themePreset,
            themeCustom: values.themeCustom ?? DEFAULT_CUSTOM_THEME,
            logoUrl: values.logoUrl ?? "",
            faviconUrl: values.faviconUrl ?? "",
          }
          logoSavedRef.current = true
          // Apply theme immediately on the active document so the Admin Panel updates without a hard reload
          if (typeof document !== "undefined") {
            document.documentElement.dataset.theme = values.themePreset
            let customStyleEl = document.getElementById("kalakriti-custom-theme")
            if (values.themePreset === "custom" && values.themeCustom) {
              if (!customStyleEl) {
                customStyleEl = document.createElement("style")
                customStyleEl.id = "kalakriti-custom-theme"
                document.head.appendChild(customStyleEl)
              }
              customStyleEl.textContent = buildCustomThemeCss(values.themeCustom)
            } else if (customStyleEl) {
              customStyleEl.remove()
            }
            // Bust browser tab favicon cache immediately after saving a theme change
            const bust = `v=${Date.now()}`
            document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"]').forEach((link) => {
              link.href = `/icon?${bust}`
            })
            document.querySelectorAll<HTMLLinkElement>('link[rel="apple-touch-icon"]').forEach((link) => {
              link.href = `/apple-icon?${bust}`
            })
          }
          onSaved(nextBaseline)
          primeArea(String(nextBaseline.pincode ?? ""), String(nextBaseline.city ?? ""), String(nextBaseline.region ?? ""))
          form.reset(nextBaseline)
          draft.clear()
          router.refresh()
        })
      },
      (invalidErrors) => {
        jumpToFirstError(Object.keys(invalidErrors))
        toast.error("Please fix the highlighted fields before saving.")
      }
    )(e)

  const navGroups: {
    label: string
    items: {
      id: SettingsSectionId
      title: string
      meta: string
      icon: LucideIcon
      dirty?: boolean
      liveDot?: boolean
      countPill?: number
    }[]
  }[] = [
    {
      label: "Storefront",
      items: [
        {
          id: "store",
          title: "Shop & Brand",
          meta: String(name || settings.shopName || "Name, tagline & socials"),
          icon: StoreIcon,
          dirty: sectionDirty.store,
        },
        {
          id: "appearance",
          title: "Theme & Appearance",
          meta:
            themePresetNow === "custom"
              ? "Custom theme"
              : (THEME_PRESETS.find((p) => p.id === themePresetNow)?.name ?? "Artisanal Terracotta"),
          icon: PaletteIcon,
          dirty: sectionDirty.appearance,
        },
        {
          id: "contact",
          title: "Contact & Location",
          meta: settings.city
            ? `${settings.city}${settings.region ? `, ${settings.region}` : ""}`
            : settings.whatsappNumber || "WhatsApp, email & address",
          icon: PhoneIcon,
          dirty: sectionDirty.contact,
        },
        {
          id: "seo",
          title: "Google & SEO",
          meta: settings.keywords.length > 0 ? `${settings.keywords.length} search keywords` : "Keywords & Google preview",
          icon: BadgePercentIcon,
          dirty: sectionDirty.seo,
        },
      ],
    },
    {
      label: "Commerce & Operations",
      items: [
        {
          id: "payments",
          title: "Payments & Tax",
          meta: `${paymentModeNow === "gateway" ? PAYMENT_GATEWAY_LABEL[(paymentGatewayNow ?? "razorpay") as PaymentGatewayProvider] : "Direct UPI"} · ${gstOn ? "GST On" : "No GST"}`,
          icon: IndianRupeeIcon,
          dirty: sectionDirty.payments,
        },
        {
          id: "shipping",
          title: "Delivery & Orders",
          meta: `${Number(fee) === 0 ? "Free delivery" : `${formatPrice(Number(fee) || 0)} delivery`} · ${settings.returnWindowDays > 0 ? `${settings.returnWindowDays}d returns` : "No returns"}`,
          icon: TruckIcon,
          dirty: sectionDirty.shipping,
        },
        {
          id: "promos",
          title: "Promo Codes",
          meta: activePromoCount > 0 ? `${activePromoCount} active coupon${activePromoCount === 1 ? "" : "s"}` : promoCodes.length > 0 ? `${promoCodes.length} saved` : "No coupons yet",
          icon: TicketPercentIcon,
          countPill: activePromoCount > 0 ? activePromoCount : undefined,
        },
        {
          id: "email",
          title: "Email & SMTP",
          meta: emailActive ? "Gmail SMTP connected" : "Not configured",
          icon: MailIcon,
          liveDot: emailActive,
        },
      ],
    },
  ]

  const activeNavItem = navGroups.flatMap((g) => g.items).find((item) => item.id === activeSection) ?? navGroups[0].items[0]

  const handleCancelForm = () => {
    if (!sectionDirty[activeSection]) {
      closeDetail()
      return
    }
    form.reset(baseline)
    draft.clear()
    primeArea(String(baseline.pincode ?? ""), String(baseline.city ?? ""), String(baseline.region ?? ""))
    closeDetail()
  }

  const storeFormPanels = (
    <>
      <div className={styles.settingsSectionStack} hidden={activeSection !== "store"}>
            <Card
              title="Shop profile"
              description="Your name and tagline appear in the header, the browser tab, Google results and WhatsApp share previews."
              icon={StoreIcon}
              dirty={shopDirty}
            >
              <div className={styles.twoColFields}>
                <TextField label="Shop name" maxLength={LIMITS.shopName.max} fieldSize="md" error={errors.shopName?.message} {...form.register("shopName")} />
                <TextField label="Tagline" maxLength={LIMITS.tagline.max} fieldSize="md" error={errors.tagline?.message} {...form.register("tagline")} />
              </div>
              <TextAreaField
                label="Description" maxLength={LIMITS.shopDescription.max}
                rows={3}
                hint={`${String(description ?? "").length}/300. Shown on Google and in the footer. Aim for about 150 characters.`}
                error={errors.description?.message}
                {...form.register("description")}
              />
              <TextAreaField
                label="Announcement banner" maxLength={LIMITS.announcement.max}
                rows={2}
                hint="Optional. One line shown at the top of every page, e.g. “Diwali sale: free delivery on all orders”. Leave empty to hide it."
                error={errors.announcement?.message}
                {...form.register("announcement")}
              />
              <div className={styles.twoColFields}>
                <TextField
                  label="Product page highlight" maxLength={LIMITS.highlightText.max} fieldSize="md"
                  hint="Short line with an icon on every product page. Leave empty for the default."
                  error={errors.highlightLine?.message}
                  {...form.register("highlightLine")}
                />
                <TextField
                  label="Home page badge" maxLength={LIMITS.highlightText.max} fieldSize="md"
                  hint="Small badge above the home headline. Leave empty for the default."
                  error={errors.heroBadge?.message}
                  {...form.register("heroBadge")}
                />
              </div>
            </Card>

            <Card title="Social links" description="Shown in the footer and on the Contact page. Paste the full link." icon={GlobeIcon} dirty={socialDirty}>
              <div className={styles.twoColFields}>
                <TextField
                  label="Instagram" kind="url"
                  fieldSize="md"
                  type="url"
                  placeholder="https://instagram.com/yourshop"
                  error={errors.instagramUrl?.message}
                  {...form.register("instagramUrl")}
                />
                <TextField
                  label="Facebook" kind="url"
                  fieldSize="md"
                  type="url"
                  placeholder="https://facebook.com/yourshop"
                  error={errors.facebookUrl?.message}
                  {...form.register("facebookUrl")}
                />
              </div>
            </Card>
          </div>

          <div className={styles.settingsSectionStack} hidden={activeSection !== "appearance"}>
            <Card
              title="Unified Theme"
              description="One palette applied across both your Storefront and Admin Panel (Light & Dark). Pick any curated preset or build your own."
              icon={PaletteIcon}
              dirty={appearanceDirty}
            >
              <ThemeSettingsSection
                value={(themePresetNow ?? settings.themePreset) as ThemePresetId}
                customColors={(themeCustomNow ?? settings.themeCustom ?? DEFAULT_CUSTOM_THEME) as CustomThemeColors}
                shopName={String(name || settings.shopName || "Kalakriti")}
                customErrors={{
                  primary: errors.themeCustom?.primary?.message,
                  background: errors.themeCustom?.background?.message,
                  foreground: errors.themeCustom?.foreground?.message,
                }}
                onChangePreset={(preset) => form.setValue("themePreset", preset, { shouldDirty: true, shouldValidate: true })}
                onChangeCustom={(next) => form.setValue("themeCustom", next, { shouldDirty: true, shouldValidate: true })}
              />
            </Card>
            <Card
              title="Logo, favicon & app icon"
              description="The logo is used for the header, phone home-screen icon, share preview and (unless you upload a favicon) the browser tab icon. Leave both empty to use the default files in the project (public/brand). The shop name above is used as the app name."
              icon={ImageIcon}
              dirty={logoDirty}
            >
              <p className={styles.logoFieldLabel}>Logo</p>
              <Controller
                control={form.control}
                name="logoUrl"
                render={({ field }) => (
                  <ImageUploader
                    logo
                    savedRef={logoSavedRef}
                    onUploadingChange={setLogoUploading}
                    value={field.value ? [String(field.value)] : []}
                    onChange={(update) => {
                      const current = form.getValues("logoUrl")
                      const next = typeof update === "function" ? update(current ? [String(current)] : []) : update
                      field.onChange(next[0] ?? "")
                    }}
                  />
                )}
              />
              {errors.logoUrl?.message && <p role="alert" className={styles.errorText}>{errors.logoUrl.message}</p>}
              {!logoNow && settings.defaultLogoSrc && (
                <p className={styles.logoDefaultNote}>
                  <Image src={settings.defaultLogoSrc} alt="" width={40} height={40} unoptimized className={styles.logoDefaultThumb} />
                  <span>Currently using the default logo from the project. Upload one above to replace it.</span>
                </p>
              )}
              <p className={styles.logoFieldLabel}>Favicon (browser tab icon, optional)</p>
              <Controller
                control={form.control}
                name="faviconUrl"
                render={({ field }) => (
                  <ImageUploader
                    logo
                    noun="favicon"
                    hint="Optional. A simple, bold square icon (at least 64×64) stays readable in a small browser tab. Leave empty to make the favicon from your logo."
                    savedRef={logoSavedRef}
                    onUploadingChange={setFaviconUploading}
                    value={field.value ? [String(field.value)] : []}
                    onChange={(update) => {
                      const current = form.getValues("faviconUrl")
                      const next = typeof update === "function" ? update(current ? [String(current)] : []) : update
                      field.onChange(next[0] ?? "")
                    }}
                  />
                )}
              />
              {errors.faviconUrl?.message && <p role="alert" className={styles.errorText}>{errors.faviconUrl.message}</p>}
              <BrandPreview shopName={String(name || settings.shopName || "Your shop")} logoUrl={logoNow ? String(logoNow) : null} faviconUrl={faviconNow ? String(faviconNow) : null} defaultSrc={settings.defaultLogoSrc} />
              {!faviconNow && <p className={styles.logoDefaultNote}>{logoNow ? "The browser tab icon is made from your logo." : "The browser tab icon uses the default favicon from the project."}</p>}
            </Card>
          </div>

          <div className={styles.settingsSectionStack} hidden={activeSection !== "contact"}>
            <Card title="Contact & WhatsApp" description="Used on the Contact page, the footer, the WhatsApp button and every WhatsApp message." icon={PhoneIcon} dirty={contactDirty}>
              <TextField
                label="WhatsApp number" kind="intlPhone"
                fieldSize="md"
                type="tel"
                inputMode="tel"
                leading="+"
                hint="Your 10-digit number is fine (91 is added for you). All “chat on WhatsApp” links open this number."
                error={errors.whatsappNumber?.message}
                {...form.register("whatsappNumber")}
              />
              <Controller
                control={form.control}
                name="phoneSameAsWhatsapp"
                render={({ field }) => (
                  <SwitchField
                    label="Customers can call me on the same number"
                    description="Turn off if your calling number is different from your WhatsApp number."
                    checked={Boolean(field.value)}
                    onCheckedChange={field.onChange}
                  />
                )}
              />
              {!phoneSame && (
                <TextField
                  label="Calling number" kind="displayPhone"
                  fieldSize="md"
                  type="tel"
                  inputMode="tel"
                  placeholder="+91 98765 43210"
                  hint="Shown on the Contact page with a “Call now” button."
                  error={errors.phone?.message}
                  {...form.register("phone")}
                />
              )}
              <div className={styles.twoColFields}>
                <TextField label="Email" kind="email" fieldSize="md" type="email" error={errors.email?.message} {...form.register("email")} />
                <TextField
                  label="Pincode"
                  kind="pincode"
                  fieldSize="md"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="e.g. 302001"
                  hint={area.hint}
                  error={errors.pincode?.message || area.error}
                  {...form.register("pincode")}
                />
                <TextField label="City / District" kind="city" fieldSize="md" error={errors.city?.message} {...form.register("city")} />
                <FormSelectField
                  control={form.control}
                  name="region"
                  label="State"
                  fieldSize="md"
                  placeholder="Select state"
                  options={stateOptions}
                />
              </div>
              <p className={styles.mutedHintText}>Anything you leave empty is simply hidden on the website.</p>
            </Card>
          </div>

          <div className={styles.settingsSectionStack} hidden={activeSection !== "seo"}>
            <Card
              title="Google & SEO"
              description="Helps people find your shop by name or by what you sell. Your website address comes from the deployment settings, not from here."
              icon={BadgePercentIcon}
              dirty={seoDirty}
            >
              <TextAreaField
                label="Search keywords" maxLength={LIMITS.keywords.max}
                rows={2}
                hint="Separate with commas, e.g. handmade gifts, home decor, scented candles."
                error={errors.keywords?.message}
                {...form.register("keywords")}
              />
              <div className={styles.seoCardPreview}>
                <p className={styles.seoUrl}>{siteConfig.url.replace(/^https?:\/\//, "")}</p>
                <p className={styles.seoTitle}>{String(name ?? "")}</p>
                <p className={styles.seoDesc}>{String(description ?? "")}</p>
              </div>
            </Card>
          </div>

          <div className={styles.settingsSectionStack} hidden={activeSection !== "payments"}>
            <Card
              title="Payment (UPI)"
              description="Direct UPI keeps fees at ₹0 with manual UTR verification. Switch to Payment Gateway anytime once your gateway API keys are configured in environment variables."
              icon={IndianRupeeIcon}
              dirty={paymentDirty}
            >
              <div className={styles.twoColFields}>
                <FormSelectField
                  control={form.control}
                  name="paymentMode"
                  label="Checkout payment mode"
                  fieldSize="md"
                  options={PAYMENT_MODE_OPTIONS}
                  error={errors.paymentMode?.message}
                />
                {paymentModeNow === "gateway" && (
                  <FormSelectField
                    control={form.control}
                    name="paymentGateway"
                    label="Gateway provider"
                    fieldSize="md"
                    options={PAYMENT_GATEWAY_OPTIONS}
                    error={errors.paymentGateway?.message}
                  />
                )}
              </div>
              {paymentModeNow === "gateway" && (
                <p className={styles.deliveryPreviewBox}>
                  {configuredGateways.includes((paymentGatewayNow ?? "razorpay") as PaymentGatewayProvider)
                    ? `${PAYMENT_GATEWAY_LABEL[(paymentGatewayNow ?? "razorpay") as PaymentGatewayProvider]} server keys are configured and ready for auto-verified online payments.`
                    : `${PAYMENT_GATEWAY_LABEL[(paymentGatewayNow ?? "razorpay") as PaymentGatewayProvider]} server keys are not configured in environment variables yet. See payment-gateway-setup.md before enabling Gateway mode.`}
                </p>
              )}
              <div className={styles.twoColFields}>
                <TextField
                  label="UPI ID" kind="upiId"
                  fieldSize="md"
                  placeholder="yourshop@okhdfcbank"
                  autoCapitalize="none"
                  autoComplete="off"
                  hint={paymentModeNow === "gateway" ? "Optional fallback / refund reference UPI ID." : "Shown on the payment screen and used in the QR code."}
                  error={errors.upiId?.message}
                  {...form.register("upiId")}
                />
                <TextField
                  label="Name shown in the UPI app" maxLength={LIMITS.payeeName.max}
                  fieldSize="md"
                  placeholder="e.g. Kalakriti"
                  hint="Should match your UPI account name."
                  error={errors.upiPayeeName?.message}
                  {...form.register("upiPayeeName")}
                />
              </div>
            </Card>

            <Card
              title="Tax & invoices"
              description="Not registered for GST? Leave this off: invoices are a Bill of Supply and no tax is shown. After you get a GSTIN, turn it on to switch to Tax Invoices."
              icon={ReceiptIcon}
              dirty={taxDirty}
            >
              <Controller
                control={form.control}
                name="gstRegistered"
                render={({ field }) => (
                  <SwitchField
                    label="I am registered under GST"
                    description="Prices you enter are treated as already including GST."
                    checked={Boolean(field.value)}
                    onCheckedChange={field.onChange}
                  />
                )}
              />
              {gstOn && (
                <div className={styles.twoColFields}>
                  <TextField
                    label="GSTIN" kind="gstin" fieldSize="md"
                    placeholder="22AAAAA0000A1Z5"
                    autoCapitalize="characters"
                    autoComplete="off"
                    error={errors.gstin?.message}
                    {...form.register("gstin")}
                  />
                  <TextField
                    label="GST rate included in prices (%)" fieldSize="md"
                    kind="money"
                    maxLength={5}
                    placeholder="12"
                    hint="One rate for every product, e.g. 5, 12 or 18. Ask your CA which applies."
                    error={errors.gstRate?.message}
                    {...form.register("gstRate")}
                  />
                </div>
              )}
              <TextField
                label="Price note" maxLength={LIMITS.priceNote.max} fieldSize="md"
                placeholder={gstOn ? "Inclusive of all taxes" : "Optional"}
                hint={gstOn ? "Shown under the price. Leave empty to use “Inclusive of all taxes”." : "Shown under the price on product pages. Leave empty to show nothing."}
                error={errors.priceNote?.message}
                {...form.register("priceNote")}
              />
              <div className={styles.twoColFields}>
                <TextField
                  label="Name on invoices" maxLength={LIMITS.legalName.max} fieldSize="md"
                  hint="Leave empty to use your shop name."
                  error={errors.legalName?.message}
                  {...form.register("legalName")}
                />
                <TextAreaField
                  label="Address on invoices" maxLength={LIMITS.businessAddress.max}
                  rows={2}
                  hint="Leave empty to use your city and state."
                  error={errors.businessAddress?.message}
                  {...form.register("businessAddress")}
                />
              </div>
            </Card>
          </div>

          <div className={styles.settingsSectionStack} hidden={activeSection !== "shipping"}>
            <Card
              title="Delivery & handling charges"
              description="Centralised courier & packaging rules. Products only declare their weight and handling class — rates apply automatically per order."
              icon={TruckIcon}
              dirty={deliveryDirty}
            >
              <div className={styles.twoColFields}>
                <TextField
                  label="Standard delivery charge" kind="money"
                  fieldSize="md"
                  inputMode="decimal"
                  leading="₹"
                  hint="Flat fee on every order. Use 0 for always-free delivery."
                  error={errors.deliveryFee?.message}
                  {...form.register("deliveryFee")}
                />
                <TextField
                  label="Free delivery on orders above" kind="money"
                  fieldSize="md"
                  inputMode="decimal"
                  leading="₹"
                  hint="Waives standard delivery. Use 0 to never offer free delivery."
                  error={errors.freeDeliveryAbove?.message}
                  {...form.register("freeDeliveryAbove")}
                />
              </div>
              <div className={styles.twoColFields}>
                <TextField
                  label="Fragile packaging fee" kind="money"
                  fieldSize="md"
                  inputMode="decimal"
                  leading="₹"
                  hint="Added once per order when any item is Fragile. 0 = free."
                  error={errors.fragileFee?.message}
                  {...form.register("fragileFee")}
                />
                <TextField
                  label="Large / bulky handling fee" kind="money"
                  fieldSize="md"
                  inputMode="decimal"
                  leading="₹"
                  hint="Added once per order for Large / bulky items (replaces fragile fee if higher). 0 = free."
                  error={errors.oversizedFee?.message}
                  {...form.register("oversizedFee")}
                />
              </div>
              <div className={styles.twoColFields}>
                <TextField
                  label="Included parcel weight (grams)" kind="digits"
                  fieldSize="md"
                  inputMode="numeric"
                  maxLength={String(LIMITS.weightGrams.max).length}
                  hint="Total order weight covered by base delivery (e.g. 1000 = 1 kg)."
                  error={errors.freeWeightGrams?.message}
                  {...form.register("freeWeightGrams")}
                />
                <TextField
                  label="Heavy parcel rate (per extra kg)" kind="money"
                  fieldSize="md"
                  inputMode="decimal"
                  leading="₹"
                  hint="Charged per started 1 kg above included weight. 0 = off."
                  error={errors.extraWeightFeePerKg?.message}
                  {...form.register("extraWeightFeePerKg")}
                />
              </div>
              {deliveryPreview && <p className={styles.deliveryPreviewBox}>{deliveryPreview}</p>}
            </Card>

            <Card title="Orders" description="Order code format, rejected-UTR expiry, and the return window." icon={ShoppingCartIcon} dirty={ordersDirty}>
              <div className={styles.ordersFieldsGrid}>
                <TextField
                  label="Order code prefix" kind="orderPrefix"
                  fieldSize="md"
                  className={styles.monoUpperInput}
                  maxLength={5}
                  hint={`Preview: ${String(prefix || "KK").toUpperCase()}-7F3K9Q. Existing orders keep their code.`}
                  error={errors.orderCodePrefix?.message}
                  {...form.register("orderCodePrefix")}
                />
                <TextField
                  label="Auto-cancel rejected UTR (hours)" kind="digits"
                  fieldSize="md"
                  inputMode="numeric"
                  maxLength={3}
                  hint="Time before an un-updated rejected UTR is cancelled and stock is released. 0 = never."
                  error={errors.unpaidOrderExpiryHours?.message}
                  {...form.register("unpaidOrderExpiryHours")}
                />
                <TextField
                  label="Return & exchange window (days)" kind="digits"
                  fieldSize="md"
                  inputMode="numeric"
                  maxLength={2}
                  containerClassName={styles.returnWindowCol}
                  hint="Days after delivery to request a return or exchange (max 90). 0 = off."
                  error={errors.returnWindowDays?.message}
                  {...form.register("returnWindowDays")}
                />
              </div>
            </Card>
          </div>
    </>
  )

  return (
    <div className={styles.settingsWorkspace} data-detail={detailOpen ? "open" : "closed"}>
      <nav aria-label="Settings sections" className={styles.settingsNavCol}>
        {isDirty && firstDirtySection && (
          <div className={styles.settingsHubUnsavedBar} role="status">
            <p className={styles.settingsUnsavedText}>
              <span className={styles.editedDot} aria-hidden />
              You have unsaved store settings changes
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => selectSection(firstDirtySection)}
              className={styles.settingsUnsavedBtn}
            >
              Review &amp; save
            </Button>
          </div>
        )}
        {navGroups.map((group) => (
          <div key={group.label} className={styles.settingsNavGroup}>
            <p className={styles.settingsGroupLabel}>{group.label}</p>
            <div
              className={styles.settingsNavList}
              role="tablist"
              aria-orientation="vertical"
              onKeyDown={(event) => {
                const flat = navGroups.flatMap((g) => g.items)
                const idx = flat.findIndex((i) => i.id === activeSection)
                if (idx < 0) return
                let nextIdx: number | null = null
                if (event.key === "ArrowDown") nextIdx = (idx + 1) % flat.length
                else if (event.key === "ArrowUp") nextIdx = (idx - 1 + flat.length) % flat.length
                else if (event.key === "Home") nextIdx = 0
                else if (event.key === "End") nextIdx = flat.length - 1
                if (nextIdx === null) return
                event.preventDefault()
                const nextId = flat[nextIdx].id
                selectSection(nextId)
                document.getElementById(`settings-tab-${nextId}`)?.focus()
              }}
            >
              {group.items.map((item) => {
                const Icon = item.icon
                const active = activeSection === item.id
                return (
                  <button
                    key={item.id}
                    id={`settings-tab-${item.id}`}
                    type="button"
                    role="tab"
                    tabIndex={active ? 0 : -1}
                    aria-selected={active}
                    aria-controls={`settings-panel-${item.id}`}
                    onClick={() => selectSection(item.id)}
                    className={cn(styles.settingsNavBtn, active && styles.settingsNavBtnActive)}
                  >
                    <span className={styles.settingsNavIcon} aria-hidden="true">
                      <Icon className={styles.iconMd} />
                    </span>
                    <span className={styles.settingsNavText}>
                      <span className={styles.settingsNavTitle}>{item.title}</span>
                      <span className={styles.settingsNavMeta}>{item.meta}</span>
                    </span>
                    <span className={styles.settingsNavEnd}>
                      {item.dirty && (
                        <>
                          <span className={styles.settingsNavDirtyDot} aria-hidden="true" title="Unsaved changes" />
                          <span className={styles.srOnly}>Unsaved changes</span>
                        </>
                      )}
                      {item.liveDot && (
                        <>
                          <span className={styles.settingsNavLiveDot} aria-hidden="true" title="Connected" />
                          <span className={styles.srOnly}>Connected</span>
                        </>
                      )}
                      {item.countPill !== undefined && (
                        <span className={styles.settingsNavCountPill}>{item.countPill}</span>
                      )}
                      <ChevronRightIcon className={styles.settingsNavChevron} aria-hidden="true" />
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      <div
        id={`settings-panel-${activeSection}`}
        role="tabpanel"
        aria-labelledby={`settings-tab-${activeSection}`}
        className={styles.settingsPaneCol}
        ref={paneRef}
      >
        <div className={styles.settingsPaneHeader}>
          <button type="button" onClick={closeDetail} className={styles.settingsBackBtn}>
            <ChevronLeftIcon className={styles.iconMd} aria-hidden="true" /> Settings
          </button>
          <h2 className={styles.settingsPaneTitle}>{activeNavItem.title}</h2>
          {sectionDirty[activeSection] && (
            <span className={styles.editedPill}>
              <span className={styles.editedDot} aria-hidden />
              Edited
            </span>
          )}
        </div>
          {draft.pending && <DraftBanner savedAt={draft.pending.savedAt} onRestore={draft.restore} onDiscard={() => void draft.discard()} />}
          {!isStoreFormSection && isDirty && firstDirtySection && (
            <div className={styles.settingsUnsavedBanner} role="status">
              <p className={styles.settingsUnsavedText}>
                <span className={styles.editedDot} aria-hidden />
                You have unsaved changes in Store Settings
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => selectSection(firstDirtySection)}
                className={styles.settingsUnsavedBtn}
              >
                Review &amp; save
              </Button>
            </div>
          )}

          <form
            onSubmit={onSubmit}
            noValidate
            className={cn(styles.formStack, !isStoreFormSection && styles.settingsPanelHidden)}
          >
            {storeFormPanels}
            <StickySaveBar
              dirty={isDirty}
              pending={pending}
              saveLabel="Save settings"
              onCancel={handleCancelForm}
            />
          </form>

          {activeSection === "promos" && <PromoCodeManager promoCodes={promoCodes} />}
          {activeSection === "email" && (
            <EmailSettingsCard
              initialSettings={emailSettings}
              shopName={settings.shopName}
              defaultRecipient={adminEmail ?? settings.email}
            />
          )}
      </div>
    </div>
  )
}
