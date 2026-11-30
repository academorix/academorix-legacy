/*
 * The pure rules of `BannerBar` (src/components/ui/banner-bar.tsx): the slim full-width bar over a screen's
 * top edge for an account-level state (sandbox academy, a deadline, limited mode). No React, no native
 * imports. Same tone rules as `Notice`: the words always come with the tone, never colour alone.
 */
import { noticeTone, type NoticeTone } from "./notice-model";

export type BannerTone = NoticeTone;

/** `summary` is the quiet default; `alert` only when the bar must interrupt. */
export type BannerRole = "summary" | "alert" | "none";

const FILL: Record<BannerTone, string> = {
  info: "bg-surface-secondary",
  success: "bg-success-soft",
  warning: "bg-warning-soft",
  danger: "bg-danger-soft",
};

/** The classes of the bar: fill, side padding and the bottom padding (`snug` is the tighter one). */
export function bannerBarClass(tone: BannerTone, snug = false): string {
  return `${FILL[tone]} px-4 ${snug ? "pb-2" : "pb-3"}`;
}

/** The bar sits under the status bar: the safe-area inset plus 8. Never below 8. */
export const bannerTopPadding = (inset: number): number => Math.max(0, inset) + 8;

/** Text and icon colours of the bar's tone. */
export const bannerTone = noticeTone;

/** A danger bar is an `alert` by default; every other tone is a `summary`. */
export function bannerRole(tone: BannerTone, role?: BannerRole): "alert" | "summary" | undefined {
  const resolved: BannerRole = role ?? (tone === "danger" ? "alert" : "summary");
  return resolved === "none" ? undefined : resolved;
}

/** The action shows only when it has both its words and something to run. */
export function bannerShowsAction(actionLabel?: string, onAction?: () => void): boolean {
  return !!actionLabel && onAction !== undefined;
}

/** The dismiss control shows only when there is something to run and a name to read out. */
export function bannerShowsDismiss(dismissLabel?: string, onDismiss?: () => void): boolean {
  return !!dismissLabel && onDismiss !== undefined;
}
