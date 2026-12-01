// Local copy: to be replaced by the shared UI kit after launch (see apps/academorix/console/src/components/platform/sub-page-header.tsx)
import { ArrowLeft } from "@gravity-ui/icons";
import { clsx } from "clsx";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { IconButton } from "./icon-button";

/*
 * Where the sub-page back arrow goes (apps/academorix/help/src/internal/standards/ui.md, "Sub-pages: the back header"). React
 * Router keeps the entry's position in `history.state.idx`: 0 on the entry the tab arrived on,
 * one more for every navigation in the app after it. So `idx > 0` means the previous entry is a
 * page of the app, and history back stays inside it; anything else (a new tab, a shared link)
 * goes to the fallback instead.
 */
export function hasInAppPrevious(state: unknown): boolean {
  if (typeof state !== "object" || state === null) return false;
  const idx = (state as { idx?: unknown }).idx;
  return typeof idx === "number" && Number.isInteger(idx) && idx > 0;
}

/*
 * The back header of a sub-page: a page with no place in the rail, reached from a list, a
 * drawer or a link (an academy, a case, a request, a shared record, the minister's report). One
 * slim bar: a back arrow (start side, mirrored in RTL), the page title, optional actions at the
 * end. Back goes to the previous page of the app when there is one, otherwise to `fallback`.
 */
export function SubPageHeader({
  title,
  actions,
  fallback = "/",
  className,
}: {
  title: string;
  /** Buttons or links at the end of the bar. */
  actions?: ReactNode;
  /** Where Back goes when the person did not arrive from a page of the app. */
  fallback?: string;
  className?: string;
}) {
  const t = useT();
  const navigate = useNavigate();
  const back = () => {
    if (hasInAppPrevious(window.history.state)) void navigate(-1);
    else void navigate(fallback);
  };
  return (
    <header
      className={clsx("flex min-h-12 items-center gap-2 border-b border-separator pb-2", className)}
      data-slot="sub-page-header"
    >
      <IconButton label={t("oversight.kit.back")} onPress={back}>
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
