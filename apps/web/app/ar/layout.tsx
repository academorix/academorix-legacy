import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import "@/styles/globals.css";

import { RootShell } from "@/components/site/root-shell";
import { siteMetadata, siteViewport } from "@/lib/marketing/seo";

/**
 * Root layout of the Arabic site (`/ar/...`): `<html lang="ar" dir="rtl">` and the brand's
 * Arabic families. Each route below is the English route's factory called with `"ar"`.
 */
export function generateMetadata(): Promise<Metadata> {
  return siteMetadata("ar");
}

export const viewport: Viewport = siteViewport;

export default function ArabicRootLayout({ children }: { children: ReactNode }) {
  return <RootShell locale="ar">{children}</RootShell>;
}
