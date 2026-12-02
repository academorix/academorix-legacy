import { usePersistentFlag } from "@academorix/console-kit/use-persistent-flag";
import { AppLayout } from "@heroui-pro/react/app-layout";
import { Sheet } from "@heroui-pro/react/sheet";
import { Sidebar } from "@heroui-pro/react/sidebar";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/components/i18n/venue-i18n";
import { RAIL_OPEN_KEY } from "@/constants/product.constant";
import { openPath } from "@/functions/product-path.function";

import { VenueRail } from "./venue-rail";
import { VenueTopBar } from "./venue-top-bar";

/*
 * Venue's frame (ui.md 5k, the console's shell): HeroUI Pro's AppLayout with the rail folded to icons, the slim
 * glass top bar, and the page as a canvas that fills the rest. The rail opens and folds as in the console, and the
 * person's choice is remembered on this device (a per-browser convenience, not a setting). Under 768 px the rail
 * is the sheet the menu toggle opens.
 */
export function VenueShell({ children }: { children: ReactNode }) {
  const t = useT();
  const navigate = useNavigate();
  // Folded unless the person opened it: Venue's plan wants the width.
  const [open, setOpen] = usePersistentFlag(RAIL_OPEN_KEY, false);
  return (
    <AppLayout
      navbar={<VenueTopBar />}
      navigate={(href: string) => openPath(href, (to) => void navigate(to))}
      scrollMode="content"
      // AppLayout renders `sidebar` as given, inside its SidebarProvider: the rail's parts need the Sidebar root.
      sidebar={
        <>
          <Sidebar aria-label={t("console.shell.navigation")}>
            <VenueRail />
          </Sidebar>
          {/* Under 768 px the Sidebar hides the rail and the menu toggle opens this sheet, which only exists when
              rendered. Its props land on a div inside the dialog, so the name goes on the dialog through a hidden
              title and the rail sits in a named navigation. */}
          <Sidebar.Mobile data-testid="rail-sheet">
            <Sheet.Heading className="sr-only">{t("console.shell.navigation")}</Sheet.Heading>
            <nav aria-label={t("console.shell.navigation")} className="contents">
              <VenueRail />
            </nav>
          </Sidebar.Mobile>
        </>
      }
      sidebarOpen={open}
      toggleShortcut={false}
      onSidebarOpenChange={setOpen}
    >
      <div className="flex h-full min-h-0 flex-col" data-testid="venue-frame">
        {children}
      </div>
    </AppLayout>
  );
}
