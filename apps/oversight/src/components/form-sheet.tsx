import { Xmark } from "@gravity-ui/icons";
import { Sheet } from "@heroui-pro/react/sheet";
import { Button } from "@heroui/react";
import type { ReactNode } from "react";

import { useI18n } from "@/lib/i18n";

/*
 * A form in a side sheet (design canvas, boards CcInspectionPlan and CcCase): the HeroUI Pro
 * Sheet, 560 wide, on the reading side's end, with the actions fixed at the foot. Mounted only
 * while open, so the form starts clean each time.
 */
export function FormSheet({
  title,
  kicker,
  onClose,
  children,
  footer,
}: {
  title: string;
  /** What the form is about, above the title: an academy, a case number. */
  kicker?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const { t, dir } = useI18n();
  return (
    <Sheet
      isDetached
      isOpen
      placement={dir === "rtl" ? "left" : "right"}
      onOpenChange={(open: boolean) => {
        if (!open) onClose();
      }}
    >
      <Sheet.Backdrop variant="opaque">
        <Sheet.Content
          className="h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)]"
          style={{ width: "min(560px, calc(100vw - 1rem))" }}
        >
          <Sheet.Dialog aria-label={title} className="flex h-full flex-col shadow-overlay">
            <Sheet.Header className="flex flex-row items-start justify-between gap-3 border-b border-separator p-4">
              <div className="min-w-0">
                {kicker ? <p className="truncate text-xs text-muted">{kicker}</p> : null}
                <Sheet.Heading className="type-section-title text-xl">{title}</Sheet.Heading>
              </div>
              <Button
                isIconOnly
                aria-label={t("oversight.drawer.close")}
                size="sm"
                variant="ghost"
                onPress={onClose}
              >
                <Xmark aria-hidden className="size-4" />
              </Button>
            </Sheet.Header>
            <Sheet.Body className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
              {children}
            </Sheet.Body>
            <Sheet.Footer className="flex flex-wrap justify-end gap-2 border-t border-separator p-4">
              {footer}
            </Sheet.Footer>
          </Sheet.Dialog>
        </Sheet.Content>
      </Sheet.Backdrop>
    </Sheet>
  );
}
