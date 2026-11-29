import { Link, buttonVariants } from "@heroui/react";
import { ArrowRight, ArrowUpRightFromSquare } from "@gravity-ui/icons";
import type { ComponentProps, ReactNode } from "react";
import { useT } from "@/components/i18n/i18n";

/*
 * Links that leave, and links that lead on (owner, 15 Nov night).
 *
 * `ExternalLink`: a link that leaves the console carries the external mark (an arrow leaving a
 * box, after the words, mirrored right to left), opens a new tab with `noopener noreferrer`, and
 * says so to screen readers. A link that stays inside never uses it.
 *
 * Two looks: a text link (default) and a button (`button="secondary"`, `size`), the same sizes
 * as the HeroUI button next to it. `ExternalMark` alone is for a control that is not an anchor
 * (a toast action), which then says "opens in a new tab" in words.
 *
 * `ArrowLink`: only the arrow moves (4 px on hover and focus), no underline, the arrow centred on
 * the line. A link inside a sentence stays a plain underlined `Link`, never an `ArrowLink`.
 */

type LinkProps = Omit<ComponentProps<typeof Link>, "children" | "target" | "rel">;

type ButtonLook = NonNullable<Parameters<typeof buttonVariants>[0]>;

/** The mark: after the words, mirrored right to left, never read out (the link says the rest). */
export function ExternalMark({ className }: { className?: string }) {
  return (
    <ArrowUpRightFromSquare
      aria-hidden
      className={["size-3.5 shrink-0 rtl:-scale-x-100", className].filter(Boolean).join(" ")}
    />
  );
}

export interface ExternalLinkProps extends LinkProps {
  href: string;
  children: ReactNode;
  /** Icon size class; default `size-3.5`. */
  markClassName?: string;
  /** Draw it as a HeroUI button of this variant instead of a text link. */
  button?: ButtonLook["variant"];
  size?: ButtonLook["size"];
}

export function ExternalLink({
  children,
  className,
  markClassName = "size-3.5",
  "aria-label": ariaLabel,
  button,
  size,
  ...rest
}: ExternalLinkProps) {
  const t = useT();
  const newTab = t("console.parts.external.newTab");
  if (button)
    return (
      // HeroUI's Link drawn with the button variants (its styles hand `.link.button` to the
      // button); `gap-2` keeps the button's own gap between the words and the mark.
      <Link
        aria-label={ariaLabel ? `${ariaLabel} ${newTab}` : undefined}
        className={[buttonVariants({ size, variant: button }), "gap-2", className]
          .filter(Boolean)
          .join(" ")}
        href={rest.href}
        rel="noopener noreferrer"
        target="_blank"
      >
        {children}
        <ExternalMark className={markClassName} />
        <span className="sr-only">{newTab}</span>
      </Link>
    );
  return (
    <Link
      {...rest}
      // A caller's own name replaces the words, so "(opens in a new tab)" is added to it.
      aria-label={ariaLabel ? `${ariaLabel} ${newTab}` : undefined}
      className={["inline-flex items-center gap-1", className].filter(Boolean).join(" ")}
      rel="noopener noreferrer"
      target="_blank"
    >
      {children}
      <ArrowUpRightFromSquare
        aria-hidden
        className={`${markClassName} shrink-0 rtl:-scale-x-100`}
      />
      <span className="sr-only">{newTab}</span>
    </Link>
  );
}

export interface ArrowLinkProps extends LinkProps {
  children: ReactNode;
}

export function ArrowLink({ children, className, ...rest }: ArrowLinkProps) {
  return (
    <Link
      {...rest}
      className={["group inline-flex items-center gap-1 no-underline hover:no-underline", className]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
      <ArrowRight
        aria-hidden
        className="size-[1em] shrink-0 transition-transform group-hover:translate-x-1 group-focus-visible:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1 rtl:group-focus-visible:-translate-x-1 motion-reduce:transition-none"
      />
    </Link>
  );
}
