"use client";

import { cn } from "@heroui/styles";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { isActiveHref } from "../util/nav-utils";
import { SmartLink, isExternal } from "../util/smart-link";

/** A footer link that marks the current page (`aria-current`; styled by `.ld-fcol a` in land.css). */
export function FooterLink({
  href,
  children,
  "aria-label": ariaLabel,
}: {
  href: string;
  children: ReactNode;
  "aria-label"?: string;
}) {
  const pathname = usePathname() ?? "/";
  if (isExternal(href)) {
    return (
      // states: styled by `.ld-fcol a` / `.lk-foot a` in land.css (hover, pressed, focus)
      <a aria-label={ariaLabel} href={href} rel="noopener noreferrer" target="_blank">
        {children}
      </a>
    );
  }
  return (
    // states: styled by `.ld-fcol a` / `.lk-foot a` in land.css (hover, pressed, focus, current)
    <SmartLink
      // Only the page itself is current (not its parents: Platform overview is not lit on a
      // capability page under it).
      aria-current={
        isActiveHref(pathname, href) &&
        pathname.replace(/(.)\/+$/, "$1") === href.split(/[?#]/)[0]?.replace(/(.)\/+$/, "$1")
          ? "page"
          : undefined
      }
      aria-label={ariaLabel}
      href={href}
      icon={false}
    >
      {children}
    </SmartLink>
  );
}

/**
 * The footer element: on a page drawn on night (Enterprise, Oversight, Data residency) it takes the
 * dark tokens with the page. Decided while rendering (the path is known on the server too), so the
 * first paint is already right.
 */
export function FooterFrame({
  darkPaths,
  className,
  children,
}: {
  darkPaths: readonly string[];
  className?: string;
  children: ReactNode;
}) {
  const pathname = (usePathname() ?? "/").replace(/(.)\/+$/, "$1");
  return (
    <footer className={cn(className, darkPaths.includes(pathname) && "dark")}>{children}</footer>
  );
}
