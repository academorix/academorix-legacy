import { ArrowUpRightFromSquare } from "@gravity-ui/icons";
import { buttonVariants } from "@heroui/react";
import { clsx } from "clsx";
import type { AnchorHTMLAttributes, ReactNode } from "react";

import { useT } from "@/lib/i18n";

/*
 * A link that leaves the console (owner rule, 15 Nov night: "all external links need the external
 * icon"). The mark, an arrow leaving a box, comes AFTER the words and turns the other way in
 * right-to-left; the link opens in a new tab with `noopener` and says so to screen readers. A link
 * that stays in the console never carries it (use `Link` from react-router for those).
 *
 * Two looks: a text link (default) and a button (`button="secondary"`, `size`), the same sizes as
 * the HeroUI button next to it. Reach for `ExternalMark` alone only where a control is not an
 * anchor (a toast action), and say "opens in a new tab" there in words.
 */

/** The mark: after the words, mirrored in right-to-left, never read out (the link says the rest). */
export function ExternalMark({ className }: { className?: string }) {
  return (
    <ArrowUpRightFromSquare
      aria-hidden
      className={clsx("size-3.5 shrink-0 rtl:-scale-x-100", className)}
    />
  );
}

type ButtonLook = Parameters<typeof buttonVariants>[0];

export function ExternalLink({
  href,
  children,
  className,
  button,
  size,
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "target" | "rel" | "children"> & {
  href: string;
  children: ReactNode;
  /** Draw it as a HeroUI button of this variant instead of a text link. */
  button?: NonNullable<ButtonLook>["variant"];
  size?: NonNullable<ButtonLook>["size"];
}) {
  const t = useT();
  return (
    <a
      {...rest}
      className={clsx(
        button
          ? buttonVariants({ size, variant: button })
          : "type-small inline-flex min-h-9 items-center gap-1 font-semibold text-link underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        className,
      )}
      href={href}
      rel="noopener noreferrer"
      target="_blank"
    >
      {children}
      <ExternalMark />
      <span className="sr-only">
        {t.dynamic("console.website.external.newTab", " (opens in a new tab)")}
      </span>
    </a>
  );
}
