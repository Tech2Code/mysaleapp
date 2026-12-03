import { Suspense } from "react"
import { CookieBanner } from "@/components/shared/cookie-banner"
import { JsonLd } from "@/components/shared/json-ld"
import { AnnouncementBar } from "@/components/store/announcement-bar"
import { CartDrawer } from "@/components/store/cart-drawer"
import { Footer } from "@/components/store/footer"
import { Header } from "@/components/store/header"
import { InstallPrompt } from "@/components/store/install-prompt"
import { MobileBottomNav } from "@/components/store/mobile-bottom-nav"
import { WhatsAppFab } from "@/components/store/whatsapp-fab"
import { getCategoriesWithCounts, getActiveProducts } from "@/features/products/queries"
import { getStoreSettings } from "@/features/settings/queries"
import { organizationJsonLd } from "@/lib/seo"
import styles from "./store-layout.module.css"

export default async function StoreLayout({ children }: LayoutProps<"/">) {
  const [categories, products, settings] = await Promise.all([
    getCategoriesWithCounts(),
    getActiveProducts(),
    getStoreSettings(),
  ])
  const nav = categories.map(({ name, slug, count }) => ({ name, slug, count }))
  const liveProducts = products.map(({ id, price, stock, name, images, slug, weightGrams, shippingClass, variants }) => ({
    id,
    price,
    stock,
    name,
    images: images.slice(0, 1), // the cart only shows the first photo
    slug,
    weightGrams,
    shippingClass,
    variants,
  }))

  return (
    <>
      <a
        href="#main"
        className={styles.skipLink}
      >
        Skip to content
      </a>
      <AnnouncementBar text={settings.announcement} />
      <Header categories={nav} />
      <main id="main" className={styles.storeMain}>
        {children}
      </main>
      <Footer categories={nav} shop={settings} />
      <MobileBottomNav />
      <CartDrawer products={liveProducts} />
      <WhatsAppFab />
      <Suspense fallback={null}>
        <InstallPrompt />
      </Suspense>
      <CookieBanner />
      <JsonLd data={organizationJsonLd(settings)} />
    </>
  )
}
