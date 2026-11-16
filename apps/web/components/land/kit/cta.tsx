import { buttonVariants, cn } from "@heroui/styles";
import Link from "next/link";
import type { ReactNode } from "react";

import { isExternal } from "../util/smart-link";

/**
 * How a call to action looks. One `primary` (lime) per view: "Book a demo". Beside it sit
 * `outline` ("Start free trial" in the header), `secondary` (the grey fill) or `ghost` (quiet text).
 */
export type CtaVariant = "primary" | "secondary" | "outline" | "ghost";

/**
 * A navigation link dressed as a HeroUI button (a link that looks like a button is still a link).
 * Tight 4px radius per the brand; a lime fill carries the keyline on paper. `data-cta` names the
 * click for analytics; `data-volt` lets the header know a lime action is on screen.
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
}: {
  href: string;
  children: ReactNode;
  variant?: CtaVariant;
  /** `lg` in heroes and closing bands, `md` in cards, `sm` in the header. */
  size?: "sm" | "md" | "lg";
  className?: string;
  onClick?: () => void;
  /** Analytics id for the click (`data-cta`); defaults to the href. */
  track?: string;
  /** Full width (phone sticky bar, plan cards). */
  block?: boolean;
  /**
   * Mark a lime button as the page's lime action (`data-volt`, the default). The shell's own
   * buttons (the header's, the product bar's) pass `false`: they step down for the page's.
   */
  volt?: boolean;
}) {
  const cls = String(
    cn(
      buttonVariants({ variant, size, fullWidth: block }),
      "rounded-(--radius) whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
      variant === "primary" && "shadow-[0_0_0_1.5px_var(--keyline)]",
      size === "lg" && "h-12 px-5 text-base",
      className,
    ) ?? "",
  );
  const props = {
    className: cls,
    "data-cta": track ?? `cta${href.replace(/[^a-z0-9]+/gi, ".").replace(/\.$/, "")}`,
    "data-volt": variant === "primary" && volt ? "" : undefined,
    onClick,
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
