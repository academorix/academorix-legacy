"use client";

import { usePathname } from "next/navigation";

import { stripLocale } from "@/src/functions/i18n/locale.function";

/**
 * The address of the page as the browser has it: `/pricing`, `/ar/pricing`. While a page is
 * rendered on the server `usePathname()` answers English's internal rewritten form (`/en/pricing`);
 * the browser has `/pricing`. Anything drawn from the path (the product bar, the lit menu, the
 * footer's night tone, the current link) must read this, or the server HTML and the first client
 * render differ and hydration fails.
 */
export function usePagePath(): string {
  const raw = usePathname() ?? "/";
  return /^\/en(\/|$)/.test(raw) ? stripLocale(raw) : raw;
}
