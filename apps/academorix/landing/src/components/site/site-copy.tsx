"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { Locale } from "@/src/functions/i18n/locale.function";
import type { SiteSettingsDoc } from "@/src/constants/marketing/content";

export interface SiteCopy {
  locale: Locale;
  settings: SiteSettingsDoc;
}

const SiteCopyContext = createContext<SiteCopy | null>(null);

/**
 * The locale's `siteSettings` for client components (header, menus, forms, consent banner,
 * pricing islands). Server components receive the same object through `SectionProps.site`.
 */
export function SiteCopyProvider({ value, children }: { value: SiteCopy; children: ReactNode }) {
  return <SiteCopyContext.Provider value={value}>{children}</SiteCopyContext.Provider>;
}

export function useSiteCopy(): SiteCopy {
  const value = useContext(SiteCopyContext);
  if (!value) throw new Error("useSiteCopy() needs <SiteCopyProvider> (RootShell renders it).");
  return value;
}

/** Like `useSiteCopy`, but `null` outside the provider (kit pieces that also render in isolation). */
export function useSiteCopyOptional(): SiteCopy | null {
  return useContext(SiteCopyContext);
}
