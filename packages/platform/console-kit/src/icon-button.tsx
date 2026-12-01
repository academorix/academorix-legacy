/*
 * An icon-only button (apps/academorix/docs/src/internal/standards/ui.md 5g.1: "icon-only buttons have a name and a matching
 * tooltip"): the HeroUI button named by `label`, with the same words in a tooltip and the
 * shortcut beside them when it has one. Every icon-only button of a console is this.
 * Moved from apps/oversight/oversight/src/components/kit-console/icon-button.tsx (ACA-1292).
 */
import { Button, Kbd, Tooltip } from "@heroui/react";
import type { ComponentProps, ReactNode, Ref } from "react";

/**
 * An icon-only button with its name in a tooltip.
 *
 * @param props.label - the accessible name and the tooltip's words
 * @param props.shortcut - a single key that also presses it, shown in the tooltip ("J")
 * @param props.placement - where the tooltip opens (below by default)
 * @param props.children - the icon
 */
export function IconButton({
  label,
  shortcut,
  placement = "bottom",
  children,
  ref,
  size = "sm",
  variant = "ghost",
  ...button
}: {
  /** The accessible name and the tooltip's words. */
  label: string;
  /** A single key that also presses it, shown in the tooltip ("J"). */
  shortcut?: string;
  placement?: ComponentProps<typeof Tooltip.Content>["placement"];
  /** The icon. */
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
} & Omit<ComponentProps<typeof Button>, "children" | "isIconOnly" | "aria-label" | "ref">) {
  return (
    <Tooltip delay={300}>
      <Button
        ref={ref}
        isIconOnly
        aria-keyshortcuts={shortcut}
        aria-label={label}
        size={size}
        variant={variant}
        {...button}
      >
        {children}
      </Button>
      <Tooltip.Content placement={placement}>
        <span className="flex items-center gap-2">
          {label}
          {shortcut ? (
            <Kbd>
              <Kbd.Content>{shortcut}</Kbd.Content>
            </Kbd>
          ) : null}
        </span>
      </Tooltip.Content>
    </Tooltip>
  );
}
