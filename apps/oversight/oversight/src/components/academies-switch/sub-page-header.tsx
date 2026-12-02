/*
 * Oversight's sub-page back header: the kit's `SubPageHeader` (packages/platform/console-kit) with
 * the router wired in. Back goes to the previous page of the app when there is one, otherwise to
 * `fallback` (apps/academorix/docs/src/internal/standards/ui.md, "Sub-pages: the back header"). The kit has no router, so this
 * thin wrapper is the app's (ACA-1292).
 */
import { hasInAppPrevious, SubPageHeader as KitSubPageHeader } from "@academorix/console-kit";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

/**
 * The bar at the top of a page with no place in the rail (an academy, a case, a request, a shared
 * record, the minister's report).
 *
 * @param props.title - the page title
 * @param props.actions - buttons or links at the end of the bar
 * @param props.fallback - where Back goes when the person did not arrive from a page of the app
 * @param props.className - extra classes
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
  const navigate = useNavigate();
  const back = () => {
    if (hasInAppPrevious(window.history.state)) void navigate(-1);
    else void navigate(fallback);
  };
  return <KitSubPageHeader actions={actions} className={className} title={title} onBack={back} />;
}
