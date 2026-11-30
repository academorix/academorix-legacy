import { ArrowLeft } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { hasInAppPrevious } from "./sub-page-back";

/*
 * The back header of a sub-page (apps/academorix/docs/src/internal/standards/ui.md, "Sub-pages: the back header"): a page
 * with no place in the sidebar, reached from a menu, a panel or a link. One slim bar: a back
 * arrow (start side, mirrored in RTL), the page title, optional actions at the end. Back goes
 * to the previous console page when there is one, otherwise to `fallback` (the dashboard).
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
  /** Where Back goes when the person did not arrive from a console page. */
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
      <Button
        isIconOnly
        aria-label={t("console.subPage.back")}
        size="sm"
        variant="ghost"
        onPress={back}
      >
        <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
      </Button>
      <h1 className="type-h3 min-w-0 flex-1 truncate">{title}</h1>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}
