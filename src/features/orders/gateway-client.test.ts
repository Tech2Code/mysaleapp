import { afterEach, describe, expect, it, vi } from "vitest"
import { openGatewayCheckout } from "./gateway-client"
import type { GatewayClientSession } from "./types"

const session: GatewayClientSession = {
  provider: "razorpay",
  currency: "INR",
  keyId: "rzp_test_x",
  orderCode: "KK-ABC123",
  shopName: "Shop",
  customerName: "A",
  customerPhone: "9876543210",
  gatewayOrderId: "order_1",
  amountPaise: 49900,
}

type Options = { handler: (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => void; modal: { ondismiss: () => void } }

/** A fake Razorpay popup: the test drives what happens inside it after open(). */
function fakePopup(script: (api: { fail: (msg: string) => void; pay: () => void; dismiss: () => void }) => void) {
  class FakeRazorpay {
    private failCb: ((r: { error?: { description?: string } }) => void) | null = null
    constructor(private options: Options) {}
    on(_event: string, cb: (r: { error?: { description?: string } }) => void) {
      this.failCb = cb
    }
    open() {
      script({
        fail: (msg) => this.failCb?.({ error: { description: msg } }),
        pay: () => this.options.handler({ razorpay_order_id: "order_1", razorpay_payment_id: "pay_1", razorpay_signature: "sig" }),
        dismiss: () => this.options.modal.ondismiss(),
      })
    }
  }
  vi.stubGlobal("window", { Razorpay: FakeRazorpay })
  vi.stubGlobal("document", { querySelector: () => ({ addEventListener: () => undefined }) })
}

afterEach(() => vi.unstubAllGlobals())

describe("openGatewayCheckout (Razorpay popup)", () => {
  it("a failed attempt followed by a successful retry in the same popup is a PAID outcome", async () => {
    fakePopup(({ fail, pay }) => {
      fail("Card declined")
      pay()
    })
    await expect(openGatewayCheckout(session)).resolves.toEqual({ status: "paid", gatewayOrderId: "order_1", paymentId: "pay_1", signature: "sig" })
  })

  it("closing the popup after a failed attempt reports that failure", async () => {
    fakePopup(({ fail, dismiss }) => {
      fail("Card declined")
      dismiss()
    })
    await expect(openGatewayCheckout(session)).resolves.toEqual({ status: "failed", error: "Card declined" })
  })

  it("closing the popup without paying is just dismissed", async () => {
    fakePopup(({ dismiss }) => dismiss())
    await expect(openGatewayCheckout(session)).resolves.toEqual({ status: "dismissed" })
  })
})
