import { useT } from "@/lib/i18n";
import { useLocation } from "react-router";

import { navItemByHref } from "@/components/dashboard/nav";
import { PlannedModulePage } from "@/components/dashboard/planned-module";
import { EmptyNote, PageHeader } from "@/components/dashboard/ui";

/**
 * Every console route without its own page renders the planned-module scaffold for its
 * nav item. A module that ships adds a real route, which takes precedence.
 */
export function PlannedRoute() {
  const t = useT();
  const { pathname } = useLocation();
  const item = navItemByHref(pathname.replace(/\/$/, "") || "/");
  if (!item)
    return (
      <div className="space-y-6">
        <title>{t("console.planned.notFoundTitle")}</title>
        <PageHeader title={t("console.planned.pageNotFound")} />
        <EmptyNote illustration="error" title={t("console.planned.nothingLivesHere")}>
          {t("console.planned.useTheSidebarOrK")}
        </EmptyNote>
      </div>
    );
  return (
    <>
      <title>{t("console.planned.titleWithItem", { item: item.label })}</title>
      <PlannedModulePage id={item.id} />
    </>
  );
}
