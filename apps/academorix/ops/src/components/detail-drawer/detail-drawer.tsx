import { Drawer } from "@heroui/react";
import { useId, type ReactNode } from "react";

import { useI18n } from "@/components/i18n/i18n";

/*
 * A side drawer for a row's details, so a list stays in view while one row is read. The
 * placement is the physical right edge in LTR and the left in RTL (the drawer's own placement is
 * physical, so the justify classes flip it with the page direction). Closes on Escape, the close
 * button and a press outside; focus returns to the row's button.
 */
export function DetailDrawer({
  isOpen,
  onClose,
  title,
  eyebrow,
  children,
  footer,
  wide = false,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** A form with several fields side by side (a policy text): 640 px instead of 440. */
  wide?: boolean;
}) {
  const { t } = useI18n();
  const headingId = useId();
  return (
    <Drawer.Backdrop isOpen={isOpen} onOpenChange={(open) => (open ? null : onClose())}>
      {/* rtl-physical: the placement prop has no logical value; the classes flip the side */}
      <Drawer.Content className="ltr:justify-end rtl:justify-start" placement="right">
        <Drawer.Dialog
          aria-labelledby={headingId}
          className={`flex h-full max-w-[calc(100vw-2rem)] flex-col ${wide ? "w-[640px]" : "w-[440px]"}`}
        >
          <Drawer.CloseTrigger aria-label={t("ops.drawer.close")} />
          <Drawer.Header className="border-b border-separator">
            {eyebrow ? <p className="type-caption text-muted">{eyebrow}</p> : null}
            <Drawer.Heading
              className="type-h2 font-heading! font-extrabold uppercase leading-tight"
              id={headingId}
            >
              {title}
            </Drawer.Heading>
          </Drawer.Header>
          <Drawer.Body className="min-h-0 flex-1 space-y-4 overflow-y-auto">{children}</Drawer.Body>
          {footer ? (
            <Drawer.Footer className="flex flex-wrap justify-between gap-2 border-t border-separator">
              {footer}
            </Drawer.Footer>
          ) : null}
        </Drawer.Dialog>
      </Drawer.Content>
    </Drawer.Backdrop>
  );
}
