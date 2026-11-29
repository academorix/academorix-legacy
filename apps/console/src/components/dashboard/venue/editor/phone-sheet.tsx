import { ChevronDown, ChevronUp } from "@gravity-ui/icons";
import { Button, Drawer } from "@heroui/react";
import type { ReactNode } from "react";

import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { useT } from "@/components/i18n/i18n";

/*
 * Below the width where a docked panel would squeeze the surface (W10) the two panels become one bottom sheet and
 * the plan fills the screen. The sheet has three heights: a peek (one docked bar under the surface with the
 * count, so the controls above it stay clear of its edge), half, and full. Half and full are a HeroUI Drawer
 * from the bottom (HeroUI Pro's Sheet is not installed on this build); Details replace the list in the same
 * sheet when something is chosen, and a segment switches between the two. The Drawer is modal and dims the page (the
 * standard scrim): while it is up the plan is not touchable, and closing it returns to the peek.
 */

export type SheetState = "peek" | "half" | "full";
export type SheetView = "list" | "aside";

export function PhoneSheet(p: {
  state: SheetState;
  onState(state: SheetState): void;
  view: SheetView;
  onView(view: SheetView): void;
  /** The count the peek shows (the spaces on the plan). */
  count: number;
  list: ReactNode;
  aside: ReactNode;
}) {
  const t = useT();
  const open = p.state !== "peek";
  const full = p.state === "full";
  return (
    <>
      <div
        className="shrink-0 border-t border-separator bg-surface px-3 py-2"
        data-testid="sheet-peek"
      >
        <Button
          aria-expanded={open}
          className="min-h-11 w-full justify-between"
          variant="secondary"
          onPress={() => p.onState("half")}
        >
          <span className="type-label">{t("console.venueEditor.sheet.peek", { n: p.count })}</span>
          <ChevronUp aria-hidden className="size-4" />
        </Button>
      </div>
      <Drawer.Backdrop
        isOpen={open}
        onOpenChange={(o) => {
          if (!o) p.onState("peek");
        }}
      >
        <Drawer.Content placement="bottom">
          <Drawer.Dialog
            aria-label={t("console.venueEditor.sheet.title")}
            className={`flex flex-col ${full ? "h-dvh rounded-none" : "h-[55dvh]"}`}
          >
            <Drawer.Handle />
            <Drawer.CloseTrigger aria-label={t("console.venueEditor.sheet.close")} />
            <div className="flex items-center gap-2 px-3 pt-1 pb-2 pe-14">
              <div className="min-w-0 flex-1">
                <ViewSegment
                  ariaLabel={t("console.venueEditor.sheet.title")}
                  options={[
                    { id: "list", label: t("console.venueEditor.sheet.list") },
                    { id: "aside", label: t("console.venueEditor.sheet.details") },
                  ]}
                  size="sm"
                  value={p.view}
                  onChange={p.onView}
                />
              </div>
              <Button
                isIconOnly
                aria-label={t(
                  full ? "console.venueEditor.sheet.shrink" : "console.venueEditor.sheet.grow",
                )}
                size="sm"
                variant="ghost"
                onPress={() => p.onState(full ? "half" : "full")}
              >
                {full ? (
                  <ChevronDown aria-hidden className="size-4" />
                ) : (
                  <ChevronUp aria-hidden className="size-4" />
                )}
              </Button>
            </div>
            <Drawer.Body className="flex min-h-0 flex-1 flex-col overflow-hidden p-0">
              {p.view === "list" ? p.list : p.aside}
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </>
  );
}
