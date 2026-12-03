import { has, msg } from "../lib.mjs"

export const description = "unverified-payment spam guard (submitted counts), UTR format, expiry clock not restarted by customer edits, refund_order caps"

export async function run(ctx) {
  const { anon, admin, rec, newOrder, mkProduct, RUN } = ctx
  const S = "payments"
  const P = await mkProduct("PAYMENTS", 150, 30)
  const NEW = (ph, extra = {}) => ({ ...ctx.cust(ph), ...extra })

  // ---- a submitted (unverified) payment still counts toward the spam guard ----
  const ph = ctx.phone()
  const mine = []
  for (let i = 0; i < 5; i++) {
    const x = await newOrder([{ productId: P.id, quantity: 1 }], ph)
    mine.push(x)
    const ref = `AUDITUTR${RUN}${i}`.toUpperCase()
    const s = await anon.rpc("submit_payment", { p_code: x.code, p_phone_last4: x.last4, p_reference: ref })
    if (s.error || s.data?.ok === false) rec(S, `submit UTR ${i + 1}`, false, msg(s) || s.data)
  }
  const sixth = await anon.rpc("create_order", { p_customer: NEW(ph), p_items: [{ productId: P.id, quantity: 1 }], p_prefix: "ZZ" })
  rec(S, "6th order from one phone with 5 submitted-but-unverified payments is refused (TOO_MANY_ORDERS)", has(sixth, "TOO_MANY_ORDERS"), msg(sixth) || "ACCEPTED")
  if (!sixth.error) {
    const row = Array.isArray(sixth.data) ? sixth.data[0] : sixth.data
    const o = (await admin.from("orders").select("id").eq("order_code", row.order_code).single()).data
    if (o) ctx.created.orders.push(o.id)
  }

  // ---- UTR format ----
  const y = await newOrder([{ productId: P.id, quantity: 1 }])
  const bad = await anon.rpc("submit_payment", { p_code: y.code, p_phone_last4: y.last4, p_reference: "short" })
  rec(S, "a too-short UTR is refused (INVALID_REFERENCE)", has(bad, "INVALID_REFERENCE"), msg(bad))

  // ---- the unpaid-order expiry clock is not restarted by the customer editing their delivery details ----
  const z = await newOrder([{ productId: P.id, quantity: 1 }])
  const before = (await ctx.getOrder(z.id)).updated_at
  await new Promise((r) => setTimeout(r, 1200))
  const edit = await anon.rpc("update_order_delivery", { p_code: z.code, p_phone_last4: z.last4, p_phone: z.ph, p_customer: NEW(z.ph, { address: "AUDIT TEST edited address 2" }) })
  const after = await ctx.getOrder(z.id)
  rec(S, "a customer delivery edit does not move updated_at (cannot renew the expiry window)", !edit.error && after.address === "AUDIT TEST edited address 2" && after.updated_at === before, edit.error ? msg(edit) : { before, after: after.updated_at })
  const note = await admin.from("orders").update({ tracking_number: "AUDITTRACK1" }).eq("id", z.id)
  const moved = await ctx.getOrder(z.id)
  rec(S, "an admin change to another column still moves updated_at", !note.error && moved.updated_at !== before, msg(note))

  // ---- refunds never exceed what was paid ----
  const w = await newOrder([{ productId: P.id, quantity: 1 }])
  const paid = await ctx.pay(w, "delivered")
  let r = await ctx.refund(admin, w.id, paid + 1, "delivered", "AUDITREFUND01", "AUDIT TEST")
  rec(S, "refunding more than was paid is refused", !!r.error, msg(r) || "ACCEPTED")
  r = await ctx.refund(admin, w.id, 10, "delivered", "AUDITREFUND02", "AUDIT TEST")
  const afterPartial = await ctx.getOrder(w.id)
  rec(S, "a partial refund is recorded and the order stays paid", !r.error && Number(afterPartial.refunded_amount) === 10 && afterPartial.payment_status === "paid", msg(r))
  r = await ctx.refund(admin, w.id, paid, "delivered", "AUDITREFUND03", "AUDIT TEST")
  rec(S, "refunding more than the remainder is refused", !!r.error, msg(r) || "ACCEPTED")
}
