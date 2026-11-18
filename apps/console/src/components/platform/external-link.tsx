import { Link } from "@heroui/react";
import { ArrowRight, ArrowUpRightFromSquare } from "@gravity-ui/icons";
import type { ComponentProps, ReactNode } from "react";
import { useT } from "@/lib/i18n";

/*
 * Links that leave, and links that lead on (owner, 15 Nov night).
 *
 * `ExternalLink`: a link that leaves the console carries the external mark (an arrow leaving a
 * box, after the words, mirrored right to left), opens a new tab with `noopener noreferrer`, and
 * says so to screen readers. A link that stays inside never uses it.
 *
 * `ArrowLink`: only the arrow moves (4 px on hover and focus), no underline, the arrow centred on
 * the line. A link inside a sentence stays a plain underlined `Link`, never an `ArrowLink`.
 */

type LinkProps = Omit<ComponentProps<typeof Link>, "children" | "target" | "rel">;

export interface ExternalLinkProps extends LinkProps {
  href: string;
  children: ReactNode;
  /** Icon size class; default `size-3.5`. */
  markClassName?: string;
}

export function ExternalLink({
  children,
  className,
  markClassName = "size-3.5",
  "aria-label": ariaLabel,
  ...rest
}: ExternalLinkProps) {
  const t = useT();
  const newTab = t("console.parts.external.newTab");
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
