import { MARK, eqn, has, msg } from "../lib.mjs"

export const description = "promo codes in create_order: percent / capped / flat rounding up to whole rupees, min order, expiry, usage limit (counted once, given back on cancel), total arithmetic"

export async function run(ctx) {
  const { anon, admin, rec, mkProduct, RUN } = ctx
  const S = "promo"
  const P = await mkProduct("PROMO", 333, 40)
  const made = []
  const mkPromo = async (suffix, fields) => {
    const code = `AUDITTEST${RUN}${suffix}`.toUpperCase().slice(0, 24)
    const r = await admin.from("promo_codes").insert({ code, discount_type: "percent", discount_value: 10, is_active: true, ...fields }).select("*").single()
    if (r.error) throw new Error("promo insert: " + r.error.message)
    made.push(r.data.id)
    return r.data
  }
  const place = (code, qty = 1) =>
    anon.rpc("create_order", { p_customer: ctx.cust(ctx.phone()), p_items: [{ productId: P.id, quantity: qty }], p_prefix: "ZZ", p_promo_code: code })
  const stored = async (r) => {
    const row = Array.isArray(r.data) ? r.data[0] : r.data
    const o = (await admin.from("orders").select("*").eq("order_code", row.order_code).single()).data
    ctx.created.orders.push(o.id)
    return o
  }
  const sumFees = (o) => (o.extra_fees ?? []).reduce((a, f) => a + Number(f.amount || 0), 0)
  const arithmetic = (o) => eqn(o.total, Number(o.subtotal) - Number(o.discount_amount) + Number(o.shipping_fee) + sumFees(o))

  try {
    // 10% of 333 = 33.3, rounded UP to a whole rupee
    const pct = await mkPromo("P", { discount_type: "percent", discount_value: 10 })
    let r = await place(pct.code)
    let o = r.error ? null : await stored(r)
    rec(S, "10% of ₹333 is ₹34 (rounded up to a whole rupee), total adds up", !r.error && eqn(o.discount_amount, 34) && arithmetic(o), r.error ? msg(r) : { d: o.discount_amount, total: o.total })

    // the cap wins over the percentage
    const cap = await mkPromo("C", { discount_type: "percent", discount_value: 50, max_discount_amount: 20 })
    r = await place(cap.code)
    o = r.error ? null : await stored(r)
    rec(S, "a capped percent code gives at most the cap (₹20)", !r.error && eqn(o.discount_amount, 20) && arithmetic(o), r.error ? msg(r) : o.discount_amount)

    // flat amounts with paise round up too
    const flat = await mkPromo("F", { discount_type: "flat", discount_value: 50.5 })
    r = await place(flat.code)
    o = r.error ? null : await stored(r)
    rec(S, "a flat ₹50.50 code gives ₹51", !r.error && eqn(o.discount_amount, 51) && arithmetic(o), r.error ? msg(r) : o.discount_amount)

    // a discount never takes the items below ₹1
    const huge = await mkPromo("H", { discount_type: "flat", discount_value: 5000 })
    r = await place(huge.code)
    o = r.error ? null : await stored(r)
    rec(S, "a flat discount bigger than the cart leaves the items at ₹1", !r.error && eqn(Number(o.subtotal) - Number(o.discount_amount), 1), r.error ? msg(r) : { sub: o.subtotal, d: o.discount_amount })

    // refused codes
    const min = await mkPromo("M", { min_order_amount: 1000 })
    r = await place(min.code)
    rec(S, "below the minimum order is refused (PROMO_MIN_ORDER)", has(r, "PROMO_MIN_ORDER"), msg(r))
    const yesterday = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10)
    const expired = await mkPromo("E", { expires_at: yesterday })
    r = await place(expired.code)
    rec(S, "an expired code is refused (PROMO_EXPIRED)", has(r, "PROMO_EXPIRED"), msg(r))
    const off = await mkPromo("O", { is_active: false })
    r = await place(off.code)
    rec(S, "an inactive code is refused (PROMO_INVALID)", has(r, "PROMO_INVALID"), msg(r))
    r = await place(`NOSUCH${RUN}`.toUpperCase().slice(0, 24))
    rec(S, "an unknown code is refused (PROMO_INVALID)", has(r, "PROMO_INVALID"), msg(r))

    // usage limit: counted once per order, given back once when the order is cancelled
    const lim = await mkPromo("L", { max_uses: 1 })
    r = await place(lim.code)
    o = r.error ? null : await stored(r)
    let row = (await admin.from("promo_codes").select("used_count").eq("id", lim.id).single()).data
    rec(S, "a used code counts 1", !r.error && row.used_count === 1, r.error ? msg(r) : row)
    r = await place(lim.code)
    rec(S, "a used-up code is refused (PROMO_LIMIT_REACHED)", has(r, "PROMO_LIMIT_REACHED"), msg(r))
    if (o) {
      const c = await admin.from("orders").update({ status: "cancelled", cancelled_by: "admin", cancel_reason: MARK, cancelled_at: new Date().toISOString() }).eq("id", o.id)
      row = (await admin.from("promo_codes").select("used_count").eq("id", lim.id).single()).data
      rec(S, "cancelling the order gives the use back exactly once", !c.error && row.used_count === 0, c.error ? msg(c) : row)
    }
  } finally {
    if (made.length) await admin.from("promo_codes").delete().in("id", made)
  }
}
