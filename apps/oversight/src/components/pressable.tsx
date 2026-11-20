import { ArrowRight, ArrowUpRightFromSquare } from "@gravity-ui/icons";
import { Button, Link, Spinner } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { useT } from "@/lib/i18n";

/*
 * The one shared pressable of the app (docs/standards/ui.md "Every interactive element has every
 * state"). Whatever is pressed and is not a HeroUI component with its own look (a name that
 * opens a drawer, a figure that filters, a footer link, a card that is a link) is a `Pressable`:
 * the React Aria button or link that HeroUI's `Button` and `Link` are built on, with none of
 * their look. React Aria sets `data-hovered`, `data-pressed`, `data-focus-visible`,
 * `data-disabled` and `data-pending`; this sets `data-selected`. The looks are in `styles.css`
 * (`.pressable`), keyed on those attributes and written from tokens:
 *
 *   hover          one surface step (text goes from muted to the foreground colour)
 *   pressed        one step further; cards scale to `--press-scale`, not under reduced motion
 *   focus visible  the 2 px ring in the focus colour, 2 px away
 *   selected       the accent tint, the strong weight and a mark the caller draws
 *   disabled       50 %, no hand; the caller says why beside it
 *   loading        a spinner in place of the content, the size unchanged, presses ignored
 *
 * `scripts/check-pressables.mjs` refuses a raw `<button>`, `<a>`, an `onClick` and
 * `role="button"` anywhere else.
 */

export type PressableLook =
  /** No look of its own: the caller's classes, with every state's ring and cursor. */
  | "bare"
  /** Words inside a line or a cell: an underline 3 px below on hover. */
  | "text"
  /** A standalone link: quiet, with an icon; never underlined (`ActionLink`). */
  | "action"
  /** A whole row or tile: the surface steps on hover and press. */
  | "row"
  /** A card that is one target: as a row, and it scales when pressed. */
  | "card"
  /** A page in a bar of pages: the current one carries the accent line and the strong weight. */
  | "nav";

export interface PressableProps {
  look?: PressableLook;
  /** An address in the app, or one that leaves it (`newTab`). Without it, a button. */
  href?: string;
  /** The link leaves the product: a new tab, and `rel="noopener noreferrer"`. */
  newTab?: boolean;
  onPress?: () => void;
  /** The pointer is on it or left it (a list row that lights its mark on a map). */
  onHoverChange?: (hovering: boolean) => void;
  /** The keyboard focus (visible focus only) is on it or left it. */
  onFocusChange?: (focused: boolean) => void;
  /** The chosen one of a set, or the page that is open. Never the same look as hover. */
  isSelected?: boolean;
  isDisabled?: boolean;
  /** Waiting for what the press started: a spinner in place, presses ignored. Buttons only. */
  isPending?: boolean;
  /** The accessible name when the content alone does not say what happens. */
  label?: string;
  /** What the press opens, for assistive technology. */
  popup?: "dialog" | "menu";
  /** The surface the pressable sits on, when it is not a plain surface: hover steps from there. */
  on?: "surface" | "secondary";
  id?: string;
  className?: string;
  children: ReactNode;
}

export function Pressable({
  look = "bare",
  href,
  newTab = false,
  onPress,
  onHoverChange,
  onFocusChange,
  isSelected,
  isDisabled,
  isPending,
  label,
  popup,
  on = "surface",
  id,
  className,
  children,
}: PressableProps) {
  const classes = clsx("pressable", `pressable--${look}`, className);
  const content = <span className="pressable__content">{children}</span>;

  if (href !== undefined) {
    return (
      <Link
        aria-current={isSelected ? "page" : undefined}
        aria-label={label}
        className={classes}
        data-on={on}
        data-selected={isSelected ? "true" : undefined}
        href={href}
        id={id}
        isDisabled={isDisabled}
        rel={newTab ? "noopener noreferrer" : undefined}
        target={newTab ? "_blank" : undefined}
        onFocusChange={onFocusChange}
        onHoverChange={onHoverChange}
        onPress={onPress}
      >
        {content}
      </Link>
    );
  }

  return (
    <Button
      aria-haspopup={popup}
      aria-label={label}
      // A selected button is a pressed toggle; one that only opens something says nothing here.
      aria-pressed={isSelected === undefined ? undefined : isSelected}
      className={classes}
      data-on={on}
      data-selected={isSelected ? "true" : undefined}
      id={id}
      isDisabled={isDisabled}
      isPending={isPending}
      onFocusChange={onFocusChange}
      onHoverChange={onHoverChange}
      onPress={onPress}
    >
      {content}
      {isPending ? <Spinner className="pressable__spinner" color="current" size="sm" /> : null}
    </Button>
  );
}

/**
 * A standalone link (ui.md "Action links and the new-tab mark"): quiet, with an icon, an arrow
 * when it goes to another page, and the new-tab mark with "(opens in a new tab)" in its name
 * when it leaves the product. Never underlined: an underline is for a link inside a sentence.
 */
export function ActionLink({
  href,
  onPress,
  icon,
  newTab = false,
  label,
  className,
  children,
}: {
  href?: string;
  onPress?: () => void;
  /** The icon before the words. Without one, the arrow or the new-tab mark is the icon. */
  icon?: ReactNode;
  newTab?: boolean;
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  const t = useT();
  const opensTab = t("oversight.public.newTab");
  return (
    <Pressable
      className={className}
      href={href}
      label={label && newTab ? `${label} (${opensTab})` : label}
      look="action"
      newTab={newTab}
      onPress={onPress}
    >
      {icon}
      <span>{children}</span>
      {newTab ? (
        <>
          <ArrowUpRightFromSquare aria-hidden className="size-3.5 shrink-0 rtl:-scale-x-100" />
          {label ? null : <span className="sr-only">({opensTab})</span>}
        </>
      ) : href !== undefined ? (
        <ArrowRight aria-hidden className="action-link__arrow size-3.5 shrink-0 rtl:-scale-x-100" />
      ) : null}
    </Pressable>
  );
}
