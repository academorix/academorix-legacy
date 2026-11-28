import { ArrowRight } from "@gravity-ui/icons";
import { Button, Link } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

/*
 * A standalone arrow link (owner rule, 15 Nov night): the words, then an arrow. Only the arrow
 * moves, 4 px toward where it points, on hover and on keyboard focus (the other way round in
 * right-to-left, where the arrow is also mirrored); the words never get an underline and the arrow
 * sits on the middle of the line. A link INSIDE a sentence is not this: it stays underlined.
 * Reduced motion keeps the arrow still. For a link that leaves the console use `ExternalLink`.
 * HeroUI's Link with `href`: React Aria's RouterProvider (app/root.tsx) navigates in the app.
 */
export function ArrowLink({
  to,
  children,
  size = "small",
  className,
}: {
  to: string;
  children: ReactNode;
  size?: "caption" | "small";
  className?: string;
}) {
  return (
    <Link
      className={clsx(
        "group inline-flex items-center gap-1 justify-self-start font-semibold text-link no-underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        size === "caption" ? "type-caption min-h-8" : "type-small min-h-9",
        className,
      )}
      href={to}
    >
      {children}
      <span
        aria-hidden
        className="inline-flex motion-safe:transition-transform motion-safe:duration-150 group-hover:translate-x-1 group-focus-visible:translate-x-1 rtl:group-hover:-translate-x-1 rtl:group-focus-visible:-translate-x-1"
      >
        <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
      </span>
    </Link>
  );
}

/**
 * The same quiet arrow for an action that is not a page (a press, not a route): a HeroUI ghost
 * button drawn as the arrow link, so it has every state (hover, pressed, focus ring, disabled).
 * A press that opens a popover says so (`aria-haspopup`); an accessible name longer than the words
 * starts with them (WCAG 2.5.3). A popover anchors on a wrapper around it (`triggerRef`).
 */
export function ArrowButton({
  onPress,
  children,
  size = "small",
  isDisabled,
  className,
  "aria-label": ariaLabel,
  "aria-haspopup": ariaHasPopup,
}: {
  onPress: () => void;
  children: ReactNode;
  size?: "caption" | "small";
  isDisabled?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-haspopup"?: "dialog" | "menu" | "listbox";
}) {
  return (
    <Button
      aria-haspopup={ariaHasPopup}
      aria-label={ariaLabel}
      className={clsx(
        "group h-auto w-auto min-w-0 justify-self-start gap-1 bg-transparent px-0 font-semibold text-link data-[hovered=true]:bg-transparent data-[pressed=true]:bg-transparent",
        size === "caption" ? "type-caption min-h-8" : "type-small min-h-9",
        className,
      )}
      isDisabled={isDisabled}
      size="sm"
      variant="ghost"
      onPress={onPress}
    >
      {children}
      <span
        aria-hidden
        className="inline-flex motion-safe:transition-transform motion-safe:duration-150 group-hover:translate-x-1 group-focus-visible:translate-x-1 rtl:group-hover:-translate-x-1 rtl:group-focus-visible:-translate-x-1"
      >
        <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
      </span>
    </Button>
  );
}
