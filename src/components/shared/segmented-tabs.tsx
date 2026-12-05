"use client"

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { type ComponentType, type KeyboardEvent, type ReactNode, type SVGProps } from "react"
import { cn } from "@/lib/utils"
import { PillTabs, useScrollableTabs } from "./pill-tabs"
import styles from "./segmented-tabs.module.css"

export type SegmentedTabItem<T extends string = string> = {
  value: T
  label?: string
  icon?: ComponentType<SVGProps<SVGSVGElement>>
  count?: number
  attention?: boolean
  ariaLabel?: string
  title?: string
  /** "pills" only: render the tab as a link (role="navigation" rows such as the profile sections). */
  href?: string
  /** "pills" only: pre-rendered icon (use it when the items are built in a Server Component). */
  iconNode?: ReactNode
}

/**
 * The app's ONE tab component, in three looks (the "pills" look is drawn by `PillTabs`, which only this file may use). Pick the look by what the tabs do, never build a new tab style:
 *  - "segmented": a small toggle tray for 2-4 options that switch a VIEW (List/Tiles, Needs action/All orders, light/dark).
 *  - "underline": a text row with an underline under the active one, for sections or queues with counts
 *    (status tabs, kinds of work). Scrolls sideways on phones, active tab scrolls into view.
 *  - "pills": separate rounded chips for filters / categories you can mix and scan (scrolls sideways on phones).
 * All three: keyboard (arrows, Home/End when role="tablist"), visible focus, 44px touch height on phones, counts and attention dots.
 */
export type TabsVariant = "segmented" | "underline" | "pills"

type SegmentedTabsProps<T extends string> = {
  /** Look of the tabs (default "segmented"). `surface`, `shape` and `size` only apply to "segmented". */
  variant?: TabsVariant
  items: readonly SegmentedTabItem<T>[]
  value: T
  onChange?: (value: T) => void
  ariaLabel: string
  /** Default "group" (segmented, underline) and "tablist" (pills). "navigation" is for pills made of links. */
  role?: "tablist" | "group" | "navigation"
  layout?: "equal" | "scroll" | "inline"
  surface?: "card" | "primary"
  shape?: "rounded" | "pill"
  size?: "sm" | "md"
  /** "pills" only: "tint" is the quiet outlined chip, "solid" (default) fills the active chip with the brand colour. */
  tone?: "solid" | "tint"
  /** "pills" only: extra node after the last chip (e.g. a "Clear" button). */
  trailing?: ReactNode
  className?: string
}

export function SegmentedTabs<T extends string>({
  variant = "segmented",
  items,
  value,
  onChange,
  ariaLabel,
  role: roleProp,
  layout = "equal",
  surface = "card",
  shape = "rounded",
  size = "md",
  tone = "solid",
  trailing,
  className,
}: SegmentedTabsProps<T>) {
  const isPills = variant === "pills"
  const isSegmented = variant === "segmented"
  const role = roleProp ?? (isPills ? "tablist" : "group")
  const isScroll = !isPills && (layout === "scroll" || !isSegmented)
  const keys = items.map((item) => item.value)
  const { listRef, itemRefs, scrollEdges, hasOverflow, centerItem, scrollByStep } =
    useScrollableTabs(keys, value, isScroll)

  const handleSelect = (nextValue: T) => {
    if (nextValue === value && isScroll) {
      centerItem(nextValue)
    }
    onChange?.(nextValue)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (role !== "tablist" || !onChange) return
    const currentIndex = items.findIndex((item) => item.value === value)
    if (currentIndex < 0) return
    let nextIndex: number | null = null
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % items.length
    else if (event.key === "ArrowLeft")
      nextIndex = (currentIndex - 1 + items.length) % items.length
    else if (event.key === "Home") nextIndex = 0
    else if (event.key === "End") nextIndex = items.length - 1
    if (nextIndex === null) return
    event.preventDefault()
    const nextKey = items[nextIndex].value
    handleSelect(nextKey)
    itemRefs.current[nextKey]?.focus({ preventScroll: true })
  }

  if (isPills) {
    return (
      <PillTabs
        items={items.map((item) => ({ ...item, label: item.label ?? "" }))}
        value={value}
        onChange={onChange}
        ariaLabel={ariaLabel}
        role={role}
        tone={tone}
        size={size}
        className={className}
        trailing={trailing}
      />
    )
  }

  const tray = (
    <div
      ref={listRef}
      role={role}
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className={cn(
        variant === "underline" && styles.underlineTray,
        isSegmented && styles.segmentedTray,
        isSegmented && layout === "equal" && styles.segmentedTrayEqual,
        isSegmented && layout === "scroll" && styles.segmentedTrayScroll,
        isSegmented && layout === "inline" && styles.segmentedTrayInline,
        isSegmented && shape === "pill" && styles.segmentedTrayPill,
        isSegmented && size === "sm" && styles.segmentedTraySm,
        !(layout === "scroll" && isSegmented) && className,
      )}
    >
      {items.map((item) => {
        const Icon = item.icon
        const active = item.value === value
        return (
          <button
            key={item.value}
            ref={(node) => {
              itemRefs.current[item.value] = node
            }}
            type="button"
            role={role === "tablist" ? "tab" : undefined}
            tabIndex={role === "tablist" ? (active ? 0 : -1) : undefined}
            aria-selected={role === "tablist" ? active : undefined}
            aria-pressed={role === "group" ? active : undefined}
            aria-label={item.ariaLabel}
            title={item.title}
            onClick={() => handleSelect(item.value)}
            className={cn(
              variant === "underline" && cn(styles.underlineBtn, active && styles.underlineBtnActive),
              isSegmented && styles.segmentBtn,
              isSegmented && layout === "scroll" && styles.segmentBtnScroll,
              isSegmented && shape === "pill" && styles.segmentBtnPill,
              isSegmented && size === "sm" && styles.segmentBtnSm,
              isSegmented && !item.label && styles.segmentBtnIconOnly,
              isSegmented && active && (surface === "primary" ? styles.segmentBtnPrimaryActive : styles.segmentBtnCardActive),
            )}
          >
            {Icon && <Icon className={styles.segmentIcon} aria-hidden="true" />}
            {item.label && <span>{item.label}</span>}
            {!isSegmented && typeof item.count === "number" && (
              <span
                className={cn(
                  styles.tabCount,
                  active && styles.tabCountActive,
                  !active && item.attention && styles.tabCountAttention,
                )}
              >
                {item.count}
              </span>
            )}
            {isSegmented && typeof item.count === "number" && (
              <span
                className={cn(
                  styles.segmentCount,
                  active
                    ? surface === "primary"
                      ? styles.segmentCountPrimaryActive
                      : styles.segmentCountCardActive
                    : item.attention
                      ? styles.segmentCountAttention
                      : styles.segmentCountDefault,
                )}
              >
                {item.attention && !active && (
                  <span aria-hidden="true" className={styles.attentionDot} />
                )}
                {item.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )

  if (!(layout === "scroll" && isSegmented)) return tray

  return (
    <div className={cn(styles.segmentedScrollShell, className)}>
      {hasOverflow && (
        <button
          type="button"
          aria-label={`Scroll ${ariaLabel} left`}
          disabled={!scrollEdges.start}
          onClick={() => scrollByStep(-1)}
          className={styles.scrollArrowBtn}
        >
          <ChevronLeftIcon className={styles.scrollArrowIcon} aria-hidden="true" />
        </button>
      )}
      {tray}
      {hasOverflow && (
        <button
          type="button"
          aria-label={`Scroll ${ariaLabel} right`}
          disabled={!scrollEdges.end}
          onClick={() => scrollByStep(1)}
          className={styles.scrollArrowBtn}
        >
          <ChevronRightIcon className={styles.scrollArrowIcon} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
