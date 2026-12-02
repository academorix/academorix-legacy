/*
 * The back header of a sub-page (apps/academorix/docs/src/internal/standards/ui.md, "Sub-pages: the back header"): a page with
 * no place in the rail, reached from a list, a drawer or a link. One slim bar: a back arrow (start
 * side, mirrored in RTL), the page title, optional actions at the end. The kit has no router: the
 * app's thin wrapper says where Back goes (`hasInAppPrevious` picks history back or the fallback).
 * Moved from apps/oversight/oversight/src/components/kit-console/sub-page-header.tsx and
 * apps/academorix/console/src/components/platform/sub-page-back.ts (ACA-1292).
 */
import { ArrowLeft } from "@gravity-ui/icons";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { IconButton } from "./icon-button";
import { useKitText } from "./kit-text";

/**
 * Whether the previous history entry is a page of the app. React Router keeps the entry's position
 * in `history.state.idx`: 0 on the entry the tab arrived on, one more for every navigation in the
 * app after it. So `idx > 0` means history back stays inside the app; anything else (a new tab, a
 * link from email or another site) goes to the fallback instead.
 *
 * @param state - `window.history.state`
 * @returns true when Back can go to the previous entry
 */
export function hasInAppPrevious(state: unknown): boolean {
  if (typeof state !== "object" || state === null) return false;
  const idx = (state as { idx?: unknown }).idx;
  return typeof idx === "number" && Number.isInteger(idx) && idx > 0;
}

/**
 * The bar at the top of a sub-page.
 *
 * @param props.title - the page title (a Latin reference number keeps its own direction)
 * @param props.actions - buttons or links at the end of the bar
 * @param props.onBack - what Back does (the app's wrapper navigates)
 * @param props.className - extra classes
 */
export function SubPageHeader({
  title,
  actions,
  onBack,
  className,
}: {
  title: string;
  /** Buttons or links at the end of the bar. */
  actions?: ReactNode;
  onBack: () => void;
  className?: string;
}) {
  const text = useKitText();
  return (
    <header
      className={clsx("flex min-h-12 items-center gap-2 border-b border-separator pb-2", className)}
      data-slot="sub-page-header"
    >
      <IconButton label={text.back} onPress={onBack}>
        <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
      </IconButton>
      <h1 className="type-section-title min-w-0 flex-1 text-xl wrap-break-word">
        {/* A title that is a Latin reference number keeps its own direction. */}
        <bdi>{title}</bdi>
      </h1>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}
