"use client"

import * as React from "react"
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog"
import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { adminNotLocked, isAdminScreenLocked, useOverlayHistory } from "@/components/ui/dialog"
import { useSwipeDismiss } from "@/hooks/use-swipe-dismiss"
import { XIcon } from "lucide-react"
import styles from "./ui.module.css"

const SheetCloseContext = React.createContext<() => void>(() => {})

function Sheet({ open: openProp, defaultOpen, onOpenChange, ...props }: SheetPrimitive.Root.Props) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen ?? false)
  const isControlled = openProp !== undefined
  const open = isControlled ? Boolean(openProp) : uncontrolledOpen

  const handleOpenChange = React.useCallback<NonNullable<SheetPrimitive.Root.Props["onOpenChange"]>>(
    (nextOpen, eventDetails) => {
      if (!nextOpen && isAdminScreenLocked()) return
      if (!isControlled) setUncontrolledOpen(nextOpen)
      onOpenChange?.(nextOpen, eventDetails)
    },
    [isControlled, onOpenChange]
  )

  const closeSheet = React.useCallback(() => {
    if (isAdminScreenLocked()) return
    if (!isControlled) setUncontrolledOpen(false)
    ;(onOpenChange as ((next: boolean) => void) | undefined)?.(false)
  }, [isControlled, onOpenChange])

  useOverlayHistory(open, closeSheet)

  return (
    <SheetCloseContext.Provider value={closeSheet}>
      <SheetPrimitive.Root data-slot="sheet" open={open} onOpenChange={handleOpenChange} {...props} />
    </SheetCloseContext.Provider>
  )
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
  return (
    <SheetPrimitive.Backdrop
      forceRender
      data-slot="sheet-overlay"
      className={cn(styles.sheetOverlay, className)}
      {...props}
    />
  )
}

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  ...props
}: SheetPrimitive.Popup.Props & {
  side?: "top" | "right" | "bottom" | "left"
  showCloseButton?: boolean
}) {
  const closeSheet = React.useContext(SheetCloseContext)
  const [popupEl, setPopupEl] = React.useState<HTMLElement | null>(null)
  useSwipeDismiss(popupEl, side, closeSheet, adminNotLocked)
  return (
    <SheetPortal>
      <SheetOverlay />
      <SheetPrimitive.Popup
        ref={setPopupEl}
        data-slot="sheet-content"
        data-side={side}
        className={cn(styles.sheetPopup, className)}
        {...props}
      >
        {children}
        {showCloseButton && (
          <SheetPrimitive.Close
            data-slot="sheet-close"
            render={
              <Button
                type="button"
                variant="ghost"
                className={styles.sheetCloseBtn}
                size="icon-sm"
              />
            }
          >
            <XIcon />
            <span className={styles.srOnly}>Close</span>
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Popup>
    </SheetPortal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn(styles.sheetHeader, className)}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn(styles.sheetFooter, className)}
      {...props}
    />
  )
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn(styles.sheetTitle, className)}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: SheetPrimitive.Description.Props) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn(styles.sheetDescription, className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
