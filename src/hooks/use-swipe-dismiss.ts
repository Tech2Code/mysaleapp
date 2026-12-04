"use client"

import { useEffect } from "react"

export type SwipeSide = "right" | "left" | "bottom" | "top"

const AXIS: Record<SwipeSide, { axis: "x" | "y"; sign: 1 | -1 }> = {
  right: { axis: "x", sign: 1 },
  left: { axis: "x", sign: -1 },
  bottom: { axis: "y", sign: 1 },
  top: { axis: "y", sign: -1 },
}

/** True when the touch started inside something that should scroll instead (a scrolled list, a sideways carousel). */
function startsInScroller(target: Element | null, root: HTMLElement, axis: "x" | "y", sign: 1 | -1): boolean {
  for (let el = target; el && el !== root; el = el.parentElement) {
    const s = getComputedStyle(el)
    if (axis === "y") {
      if (!/(auto|scroll)/.test(s.overflowY) || el.scrollHeight <= el.clientHeight) continue
      const atEdge = sign > 0 ? el.scrollTop <= 0 : el.scrollTop + el.clientHeight >= el.scrollHeight - 1
      if (!atEdge) return true
    } else if (/(auto|scroll)/.test(s.overflowX) && el.scrollWidth > el.clientWidth) {
      return true
    }
  }
  return false
}

/**
 * Drag a popup toward the edge it is docked to and let go to close it (phone gesture). The popup follows the finger,
 * closes past 30% of its size or on a quick flick, otherwise springs back. Touch only; mouse and keyboard are untouched.
 * `canDismiss` lets the caller veto (e.g. admin PIN lock); a vetoed swipe springs back.
 */
export function useSwipeDismiss(
  el: HTMLElement | null,
  side: SwipeSide,
  onDismiss: () => void,
  canDismiss: () => boolean = () => true,
  enabled = true
) {
  useEffect(() => {
    if (!el || !enabled) return
    const { axis, sign } = AXIS[side]
    const fn = axis === "x" ? "translateX" : "translateY"
    let sx = 0
    let sy = 0
    let t0 = 0
    let dist = 0
    let mode: "idle" | "pending" | "drag" | "ignore" = "idle"

    const settle = (dismiss: boolean) => {
      el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)"
      el.style.transform = dismiss ? `${fn}(${sign * 100}%)` : ""
      if (!dismiss) window.setTimeout(() => { el.style.transition = "" }, 240)
    }
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) { mode = "ignore"; return }
      sx = e.touches[0].clientX
      sy = e.touches[0].clientY
      t0 = e.timeStamp
      dist = 0
      mode = startsInScroller(e.target as Element | null, el, axis, sign) ? "ignore" : "pending"
    }
    const onMove = (e: TouchEvent) => {
      if (mode === "idle" || mode === "ignore") return
      const dx = e.touches[0].clientX - sx
      const dy = e.touches[0].clientY - sy
      const main = (axis === "x" ? dx : dy) * sign
      const cross = Math.abs(axis === "x" ? dy : dx)
      if (mode === "pending") {
        if (Math.abs(main) < 8 && cross < 8) return
        if (main <= cross) { mode = "ignore"; return }
        mode = "drag"
        el.style.transition = "none"
      }
      e.preventDefault()
      dist = Math.max(0, main)
      el.style.transform = `${fn}(${sign * dist}px)`
    }
    const onEnd = (e: TouchEvent) => {
      const dragging = mode === "drag"
      mode = "idle"
      if (!dragging) return
      const size = axis === "x" ? el.offsetWidth : el.offsetHeight
      const flick = dist / Math.max(1, e.timeStamp - t0) > 0.6
      const dismiss = (dist > size * 0.3 || flick) && canDismiss()
      settle(dismiss)
      if (dismiss) onDismiss()
    }
    const onCancel = () => {
      const dragging = mode === "drag"
      mode = "idle"
      if (dragging) settle(false)
    }

    el.addEventListener("touchstart", onStart, { passive: true })
    el.addEventListener("touchmove", onMove, { passive: false })
    el.addEventListener("touchend", onEnd)
    el.addEventListener("touchcancel", onCancel)
    return () => {
      el.removeEventListener("touchstart", onStart)
      el.removeEventListener("touchmove", onMove)
      el.removeEventListener("touchend", onEnd)
      el.removeEventListener("touchcancel", onCancel)
    }
  }, [el, side, onDismiss, canDismiss, enabled])
}
