import { buttonVariants, cn } from "@heroui/styles";
import Link from "@/src/components/land/kit/page-link";
import type { ComponentProps, MouseEvent, ReactNode } from "react";

import { isExternal } from "../util/smart-link";

/**
 * How a call to action looks. One `primary` (lime) per view: "Book a demo". Beside it sit
 * `secondary` (the flat button: "Start free trial" in the header) or `ghost` (quiet text).
 * `outline` is gone from the design; the header, product bar, mobile menu, plan comparison and
 * estimator still pass it until their owners change the word, and it draws as `secondary`.
 */
export type CtaVariant = "primary" | "secondary" | "ghost";

/**
 * A navigation link dressed as a HeroUI button (a link that looks like a button is still a link).
 * Corner, focus ring, size and the key's edge come from the library button and the shared layer
 * (`size="lg"` is the library's own large button). `data-cta` names the click for analytics; `data-volt` lets the header know a lime action is on screen.
 */
export function Cta({
  href,
  children,
  variant = "primary",
  size = "md",
  className,
  onClick,
  track,
  block,
  volt = true,
  primary,
  download,
  rel,
  "aria-label": ariaLabel,
}: {
  href: string;
  children: ReactNode;
  variant?: CtaVariant;
  /** `lg` in heroes and closing bands, `md` in cards, `sm` in the header. */
  size?: "sm" | "md" | "lg";
  className?: string;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
  /** Analytics id for the click (`data-cta`); defaults to the href. */
  track?: string;
  /** Full width (phone sticky bar, plan cards). */
  block?: boolean;
  /**
   * Mark a lime button as the page's lime action (`data-volt`, the default). The shell's own
   * buttons (the header's, the product bar's) pass `false`: they step down for the page's.
   */
  volt?: boolean;
  /**
   * The page's primary call to action (`data-primary-cta`): the hero's. While it is on screen the
   * header's action is the ghost button (shell/primary-cta.ts; ui.md "Floating sub-nav pill").
   * Unmarked, the first lime action in the hero stands for it.
   */
  primary?: boolean;
  /** A file download: the browser saves the target instead of opening it. */
  download?: ComponentProps<"a">["download"];
  /** Link relation, for a link that must send no Referer (`noreferrer`). */
  rel?: string;
  /** A name that says more than the visible words (a download names its file). */
  "aria-label"?: string;
}) {
  const cls = String(
    cn(
      buttonVariants({
        variant,
        size,
        fullWidth: block,
      }),
      "whitespace-nowrap",
      size === "lg" && "h-(--ld-control-lg)",
      className,
    ) ?? "",
  );
  const props = {
    className: cls,
    "data-cta": track ?? `cta${href.replace(/[^a-z0-9]+/gi, ".").replace(/\.$/, "")}`,
    "data-volt": variant === "primary" && volt ? "" : undefined,
    "data-primary-cta": primary ? "" : undefined,
    onClick,
    download,
    rel,
    "aria-label": ariaLabel,
  };
  if (isExternal(href) || href.startsWith("mailto:") || href.startsWith("tel:")) {
    return (
      <a {...props} href={href}>
        {children}
      </a>
    );
  }
  return (
    <Link {...props} href={href}>
      {children}
    </Link>
  );
}

/** A row of actions: wraps on small screens. */
export function Actions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("ld-actions", className)}>{children}</div>;
}
