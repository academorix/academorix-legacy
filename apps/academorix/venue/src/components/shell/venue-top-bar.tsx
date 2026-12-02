import { useCurrentPageCrumb } from "@academorix/console-kit/page-crumb";
import { ScopeSwitcher } from "@academorix/tenancy/web";
import { Breadcrumbs } from "@heroui/react";
import { AppLayout } from "@heroui-pro/react/app-layout";
import { useSidebar } from "@heroui-pro/react/sidebar";

import { useT } from "@/components/i18n/venue-i18n";

/*
 * The slim top bar (ui.md 5g.3): the navigation toggle, the breadcrumb (Schedule, Venue, then the record a page
 * names with `usePageCrumb`), and, on the right, what the page puts there. Folded, the scope switcher sits here (the
 * rail head has no room for it). The bar is one glass band with one bottom hairline; the page's own toolbar sits
 * under it.
 */
export function VenueTopBar() {
  const t = useT();
  const record = useCurrentPageCrumb();
  const { isOpen, isMobile } = useSidebar();
  const folded = !isOpen && !isMobile;
  return (
    <div
      className="glass flex min-h-14 items-center gap-1 border-b ps-1.5 pe-1.5 pt-[env(safe-area-inset-top)] sm:gap-1.5 sm:px-4"
      data-testid="top-bar"
    >
      <AppLayout.MenuToggle aria-label={t("console.shell.openNavigation")} className="size-11" />
      <Breadcrumbs aria-label={t("console.shell.breadcrumb")} className="min-w-0 flex-1">
        <Breadcrumbs.Item>{t.dynamic("nav.section.schedule", "Schedule")}</Breadcrumbs.Item>
        <Breadcrumbs.Item href={record ? "/venue" : undefined}>
          {t("help.page.venue.title")}
        </Breadcrumbs.Item>
        {record ? <Breadcrumbs.Item>{record}</Breadcrumbs.Item> : null}
      </Breadcrumbs>
      {folded ? <ScopeSwitcher label={t("console.shell.scope")} /> : null}
    </div>
  );
}
