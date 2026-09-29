import { ArrowUpRightFromSquare } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

/** True for links that leave the site (`https://status.academorix.com`). */
export function isExternal(href: string): boolean {
  return /^https?:\/\//.test(href);
}

/**
 * A link that is `next/link` inside the site and a new-tab `<a>` (with an icon and a
 * screen-reader note) when it leaves it.
 */
export function SmartLink({
  href,
  children,
  className,
  newTabLabel,
  icon = true,
  ...rest
}: Omit<ComponentProps<typeof Link>, "href"> & {
  href: string;
  children: ReactNode;
  /** Screen-reader suffix, e.g. "(opens in a new tab)". */
  newTabLabel?: string;
  /** Show the external-link icon. */
  icon?: boolean;
}) {
  if (!isExternal(href)) {
    return (
      <Link className={className} href={href} {...rest}>
        {children}
      </Link>
    );
  }
  return (
    <a
      className={className}
      href={href}
      rel="noopener noreferrer"
      target="_blank"
      onClick={rest.onClick}
      aria-current={rest["aria-current"]}
    >
      {children}
      {icon ? (
        <ArrowUpRightFromSquare
          aria-hidden
          className={cn("inline size-3 shrink-0 opacity-70 rtl:-scale-x-100")}
        />
      ) : null}
      {newTabLabel ? <span className="sr-only"> {newTabLabel}</span> : null}
    </a>
  );
}
