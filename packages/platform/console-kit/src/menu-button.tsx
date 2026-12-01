import { Sheet } from "@heroui-pro/react/sheet";
import { Dropdown, Menu } from "@heroui/react";
import { useState, type ComponentProps, type ReactElement, type ReactNode } from "react";

import { usePhone } from "./core/react/use-phone";

/*
 * A small menu from a button (apps/academorix/docs/src/internal/standards/ui.md "Where a menu opens"): the account menu, the
 * demo menu, a figure's menu, the language menu. It floats 8 px from its button, lined up with
 * the button's edge, and never covers it. At phone width nothing floats: the same items come up
 * as a bottom sheet over the scrim, closed by a choice, the scrim, Escape or a swipe down.
 *
 * The items are `Dropdown.Item` and `Dropdown.Section` in both forms. Moved from
 * apps/oversight/oversight/src/components/menu-button/menu-button.tsx (ACA-1292), which now
 * re-exports it; the app's stylesheet gives `overlay-scrim` and `overlay-panel` their look.
 */
/**
 * A menu from a button; a bottom sheet at phone width.
 *
 * @param props.label - the menu's accessible name, and the sheet's title on a phone
 * @param props.renderTrigger - draws the button (handed the press that opens the sheet on a phone)
 * @param props.placement - where the menu floats from its button
 * @param props.className - the floating panel's width
 * @param props.children - `Dropdown.Item` and `Dropdown.Section`
 */
export function MenuButton({
  label,
  renderTrigger,
  placement = "bottom end",
  className,
  children,
  ...menu
}: {
  /** The menu's accessible name, and the sheet's title on a phone. */
  label: string;
  /**
   * The button. On a phone it is handed the press that opens the sheet; elsewhere the dropdown
   * itself listens to it.
   */
  renderTrigger: (open?: () => void) => ReactElement;
  /** Below the button, at its end edge, unless the button sits somewhere else. */
  placement?: "bottom end" | "bottom start" | "top start" | "top end";
  /** The floating panel's width. */
  className?: string;
  children: ReactNode;
} & Pick<
  ComponentProps<typeof Dropdown.Menu>,
  "selectedKeys" | "selectionMode" | "onSelectionChange" | "onAction"
>) {
  const phone = usePhone();
  const [isOpen, setOpen] = useState(false);

  if (!phone)
    return (
      <Dropdown>
        {renderTrigger()}
        <Dropdown.Popover className={className} offset={8} placement={placement}>
          <Dropdown.Menu aria-label={label} {...menu}>
            {children}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    );

  return (
    <>
      {renderTrigger(() => setOpen(true))}
      <Sheet isOpen={isOpen} placement="bottom" onOpenChange={setOpen}>
        <Sheet.Backdrop className="overlay-scrim" variant="opaque">
          <Sheet.Content className="overlay-panel max-h-[88dvh]">
            <Sheet.Dialog aria-label={label} className="flex max-h-[88dvh] flex-col">
              <Sheet.Handle />
              <Sheet.Header className="px-4 pb-1">
                <Sheet.Heading className="type-section-title">{label}</Sheet.Heading>
              </Sheet.Header>
              <Sheet.Body className="min-h-0 overflow-y-auto pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                <Menu aria-label={label} onClose={() => setOpen(false)} {...menu}>
                  {children}
                </Menu>
              </Sheet.Body>
            </Sheet.Dialog>
          </Sheet.Content>
        </Sheet.Backdrop>
      </Sheet>
    </>
  );
}
