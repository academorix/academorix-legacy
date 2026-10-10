import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import "@/styles/globals.css";

import { RootShell } from "@/components/site/root-shell";
import { siteMetadata, siteViewport } from "@/lib/marketing/seo";

/**
 * Root layout of the Russian site (`/ru/...`): `<html lang="ru" dir="ltr">`. Each route below
 * is the English route's factory called with `"ru"`.
 */
export function generateMetadata(): Promise<Metadata> {
  return siteMetadata("ru");
}

export const viewport: Viewport = siteViewport;

export default function RussianRootLayout({ children }: { children: ReactNode }) {
  return <RootShell locale="ru">{children}</RootShell>;
}
