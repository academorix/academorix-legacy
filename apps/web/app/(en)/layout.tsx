import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import "@/styles/globals.css";

import { RootShell } from "@/components/site/root-shell";
import { siteMetadata, siteViewport } from "@/lib/marketing/seo";

/** Root layout of the English site (served unprefixed). The Arabic site's is `app/ar/layout.tsx`. */
export function generateMetadata(): Promise<Metadata> {
  return siteMetadata("en");
}

export const viewport: Viewport = siteViewport;

export default function EnglishRootLayout({ children }: { children: ReactNode }) {
  return <RootShell locale="en">{children}</RootShell>;
}
