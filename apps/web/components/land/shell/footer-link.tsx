"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { isActiveHref } from "../util/nav-utils";
import { SmartLink } from "../util/smart-link";

/** A footer link that marks the current page (`aria-current`; styled by `.ld-fcol a` in land.css). */
export function FooterLink({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  return (
    // states: styled by `.ld-fcol a` in land.css (hover, pressed, focus, current)
    <SmartLink aria-current={isActiveHref(pathname, href) ? "page" : undefined} href={href}>
      {children}
    </SmartLink>
  );
}
