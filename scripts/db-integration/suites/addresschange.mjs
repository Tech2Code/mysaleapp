import { NO_ID, has, msg } from "../lib.mjs"

export const description =
  "address rule: pending = edit, confirmed = request (approve / reject / withdraw), packed = locked; pack is blocked while a request is open; cancel / revert close it"

// The test admin is also the customer: orders are placed with the admin session, so auth.uid() owns them.
export async function run(ctx) {
  const { anon, admin, rec } = ctx
  const S = "addresschange"
  const prod = await ctx.mkProduct("ADDR", 100, 20)
  const NEW = (extra = {}) => ({ name: "AUDIT TEST", phone: "9000000042", address: "AUDIT TEST new address 7", city: "Newcity", pincode: "110002", note: "", ...extra })
  const reqs = async (orderId) => (await admin.from("address_change_requests").select("*").eq("order_id", orderId).order("created_at")).data ?? []
  const status = async (id) => (await ctx.getOrder(id)).status

  const place = async () => {
    const o = await ctx.newOrder([{ productId: prod.id, quantity: 1 }], ctx.phone(), admin)
    return o
  }
  const confirm = async (o) => {
    await ctx.pay(o, "confirmed")
  }

  // ---------- pending: direct edit, no request ----------
  const A = await place()
  rec(S, "order is owned by the test admin session", (await ctx.getOrder(A.id)).user_id === ctx.adminUid)
  let r = await admin.rpc("request_address_change", { p_code: A.code, p_customer: NEW() })
  rec(S, "pending order: request refused (NOT_REQUESTABLE)", has(r, "NOT_REQUESTABLE"), msg(r))
  r = await admin.rpc("update_order_delivery", { p_code: A.code, p_phone_last4: null, p_customer: NEW({ address: "AUDIT TEST edited while pending" }) })
  let row = await ctx.getOrder(A.id)
  rec(S, "pending order: direct edit works and stamps delivery_updated_at", !r.error && row.address === "AUDIT TEST edited while pending" && !!row.delivery_updated_at, msg(r))
  const stamp = row.delivery_updated_at

  // ---------- confirmed: direct edit locked, request allowed ----------
  await confirm(A)
  r = await admin.rpc("update_order_delivery", { p_code: A.code, p_phone_last4: null, p_customer: NEW() })
  rec(S, "confirmed order: direct edit refused (NOT_EDITABLE)", has(r, "NOT_EDITABLE"), msg(r))

  const cur = await ctx.getOrder(A.id)
  const same = { name: cur.customer_name, phone: cur.phone, address: cur.address, city: cur.city, pincode: cur.pincode, note: cur.note ?? "" }
  r = await admin.rpc("request_address_change", { p_code: A.code, p_customer: same })
  rec(S, "request with the same address refused (NO_CHANGE)", has(r, "NO_CHANGE"), msg(r))
  r = await admin.rpc("request_address_change", { p_code: A.code, p_customer: NEW({ pincode: "12" }) })
  rec(S, "request with a bad pincode refused (INVALID_PINCODE)", has(r, "INVALID_PINCODE"), msg(r))
  r = await admin.rpc("request_address_change", { p_code: A.code, p_customer: NEW({ phone: "1234567890" }) })
  rec(S, "request with a bad phone refused (INVALID_PHONE)", has(r, "INVALID_PHONE"), msg(r))
  r = await anon.rpc("request_address_change", { p_code: A.code, p_customer: NEW() })
  rec(S, "anon cannot request (permission denied)", r.error?.code === "42501", msg(r))

  r = await admin.rpc("request_address_change", { p_code: A.code, p_customer: NEW() })
  const first = (await reqs(A.id))[0]
  row = await ctx.getOrder(A.id)
  rec(S, "valid request is stored as 'requested' and the order is untouched", !r.error && first?.status === "requested" && row.address === cur.address, msg(r))
  r = await admin.rpc("request_address_change", { p_code: A.code, p_customer: NEW({ address: "AUDIT TEST another 9" }) })
  rec(S, "second open request refused (REQUEST_ALREADY_OPEN)", has(r, "REQUEST_ALREADY_OPEN"), msg(r))

  // ---------- pack is blocked while a request is open ----------
  let u = await admin.from("orders").update({ status: "packed" }).eq("id", A.id)
  rec(S, "cannot mark packed while a request is open (ADDRESS_REQUEST_OPEN)", has(u, "ADDRESS_REQUEST_OPEN") && (await status(A.id)) === "confirmed", msg(u))
  u = await admin.from("orders").update({ status: "shipped", shipping_carrier: "AuditPost" }).eq("id", A.id)
  rec(S, "cannot mark shipped while a request is open", has(u, "ADDRESS_REQUEST_OPEN") && (await status(A.id)) === "confirmed", msg(u))

  // ---------- withdraw ----------
  r = await anon.rpc("withdraw_address_change", { p_request_id: first.id })
  rec(S, "anon cannot withdraw (permission denied)", r.error?.code === "42501", msg(r))
  r = await admin.rpc("withdraw_address_change", { p_request_id: first.id })
  rec(S, "owner withdraws the request", !r.error && (await reqs(A.id))[0].status === "withdrawn", msg(r))
  r = await admin.rpc("withdraw_address_change", { p_request_id: first.id })
  rec(S, "withdrawing twice refused (REQUEST_NOT_OPEN)", has(r, "REQUEST_NOT_OPEN"), msg(r))

  // ---------- reject ----------
  await admin.rpc("request_address_change", { p_code: A.code, p_customer: NEW() })
  let open = (await reqs(A.id)).find((x) => x.status === "requested")
  r = await admin.rpc("decide_address_change", { p_request_id: open.id, p_approve: false, p_note: "  " })
  rec(S, "reject without a reason refused (NOTE_REQUIRED)", has(r, "NOTE_REQUIRED"), msg(r))
  r = await anon.rpc("decide_address_change", { p_request_id: open.id, p_approve: true })
  rec(S, "anon cannot decide (permission denied)", r.error?.code === "42501", msg(r))
  r = await admin.rpc("decide_address_change", { p_request_id: open.id, p_approve: false, p_note: "AUDIT TEST not possible" })
  row = await ctx.getOrder(A.id)
  const rej = (await reqs(A.id)).find((x) => x.id === open.id)
  rec(S, "reject keeps the address and stores the reason", !r.error && rej.status === "rejected" && rej.admin_note === "AUDIT TEST not possible" && row.address === cur.address && !!rej.decided_at, msg(r))
  r = await admin.rpc("decide_address_change", { p_request_id: open.id, p_approve: true })
  rec(S, "deciding twice refused (REQUEST_NOT_OPEN)", has(r, "REQUEST_NOT_OPEN"), msg(r))

  // ---------- approve ----------
  r = await admin.rpc("request_address_change", { p_code: A.code, p_customer: NEW({ note: "AUDIT TEST ring the bell" }) })
  open = (await reqs(A.id)).find((x) => x.status === "requested")
  r = await admin.rpc("decide_address_change", { p_request_id: open.id, p_approve: true })
  row = await ctx.getOrder(A.id)
  const appr = (await reqs(A.id)).find((x) => x.id === open.id)
  rec(
    S,
    "approve applies the whole address (name, phone, address, city, pincode, note)",
    !r.error && appr.status === "approved" && row.address === "AUDIT TEST new address 7" && row.city === "Newcity" && row.pincode === "110002" && row.phone === "9000000042" && row.note === "AUDIT TEST ring the bell",
    msg(r) || { address: row.address, city: row.city, pincode: row.pincode, note: row.note }
  )
  rec(S, "approve does not stamp delivery_updated_at as a customer edit (0085)", row.delivery_updated_at === stamp, { before: stamp, after: row.delivery_updated_at })

  r = await admin.rpc("request_address_change", { p_code: A.code, p_customer: NEW({ address: "AUDIT TEST fourth try" }) })
  rec(S, "a 4th request on the same order is refused (REQUEST_LIMIT_REACHED; withdrawn and decided ones count)", has(r, "REQUEST_LIMIT_REACHED") && (await reqs(A.id)).length === 3, msg(r))

  // ---------- packed: locked ----------
  u = await admin.from("orders").update({ status: "packed" }).eq("id", A.id)
  rec(S, "after the decision the order can be packed", !u.error && (await status(A.id)) === "packed", msg(u))
  r = await admin.rpc("request_address_change", { p_code: A.code, p_customer: NEW({ address: "AUDIT TEST too late" }) })
  rec(S, "packed order: request refused (NOT_REQUESTABLE)", has(r, "NOT_REQUESTABLE"), msg(r))
  r = await admin.rpc("update_order_delivery", { p_code: A.code, p_phone_last4: null, p_customer: NEW({ address: "AUDIT TEST too late" }) })
  rec(S, "packed order: direct edit refused (NOT_EDITABLE)", has(r, "NOT_EDITABLE"), msg(r))

  // ---------- approve is refused once the order is not confirmed ----------
  const B = await place()
  await confirm(B)
  await admin.rpc("request_address_change", { p_code: B.code, p_customer: NEW() })
  const bReq = (await reqs(B.id)).find((x) => x.status === "requested")
  // revert confirmed -> pending closes the request (0086)
  u = await admin.from("orders").update({ status: "pending" }).eq("id", B.id)
  const bAfter = (await reqs(B.id)).find((x) => x.id === bReq.id)
  rec(S, "revert confirmed -> pending closes the open request with a note", !u.error && bAfter.status === "rejected" && /pending/i.test(bAfter.admin_note ?? ""), msg(u) || bAfter)
  r = await admin.rpc("decide_address_change", { p_request_id: bReq.id, p_approve: true })
  rec(S, "a closed request cannot be approved (REQUEST_NOT_OPEN)", has(r, "REQUEST_NOT_OPEN"), msg(r))

  // ---------- cancel closes the request ----------
  const C = await place()
  await confirm(C)
  await admin.rpc("request_address_change", { p_code: C.code, p_customer: NEW() })
  const cReq = (await reqs(C.id)).find((x) => x.status === "requested")
  r = await admin.rpc("cancel_order", { p_code: C.code, p_phone_last4: null, p_reason: "AUDIT TEST cancel", p_phone: null })
  const cAfter = (await reqs(C.id)).find((x) => x.id === cReq.id)
  rec(S, "cancelling the order closes the open request", !r.error && cAfter.status === "rejected" && /cancelled/i.test(cAfter.admin_note ?? ""), msg(r) || cAfter)

  // ---------- table lockdown ----------
  const ins = await admin.from("address_change_requests").insert({ order_id: NO_ID, customer_name: "AUDIT TEST", phone: "9000000042", address: "AUDIT TEST x", city: "Ab", pincode: "110002" })
  rec(S, "no direct insert into the requests table, even for the admin", !!ins.error, msg(ins))
  const upd = await admin.from("address_change_requests").update({ status: "approved" }).eq("order_id", A.id).select("id")
  rec(S, "no direct update of the requests table, even for the admin", !!upd.error || (upd.data ?? []).length === 0, msg(upd) || { rows: upd.data?.length })
  const an = await anon.from("address_change_requests").select("id").limit(1)
  rec(S, "anon cannot read the requests table", !!an.error, msg(an))
}
