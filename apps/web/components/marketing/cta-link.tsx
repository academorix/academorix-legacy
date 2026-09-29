import { buttonVariants, cn } from "@heroui/styles";
import Link from "next/link";
import type { ReactNode } from "react";

type Variant = "primary" | "secondary" | "tertiary" | "ghost" | "outline";

/**
 * A navigation link dressed as a HeroUI button (a link that looks like a button is still a
 * link). Tight 4px radius per the brand; primary volt fills carry the keyline on paper.
 */
export function CtaLink({
  href,
  children,
  variant = "primary",
  size = "md",
  className,
  onClick,
  track,
}: {
  href: string;
  /** Analytics id for the click (`data-cta`); defaults to the href. */
  track?: string;
  children: ReactNode;
  variant?: Variant;
  size?: "sm" | "md" | "lg";
  className?: string;
  onClick?: () => void;
}) {
  const cls = cn(
    buttonVariants({ variant, size }),
    "rounded-(--radius) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
    variant === "primary" && "shadow-[0_0_0_1.5px_var(--keyline)]",
    className,
  );
  return (
    <Link
      className={String(cls ?? "")}
      data-cta={track ?? `cta${href.replace(/[^a-z0-9]+/gi, ".").replace(/\.$/, "")}`}
      data-volt={variant === "primary" ? "" : undefined}
      href={href}
      onClick={onClick}
    >
      {children}
    </Link>
  );
}
