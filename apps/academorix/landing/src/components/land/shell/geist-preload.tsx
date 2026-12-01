"use client";

import { usePathname } from "next/navigation";
import { preload } from "react-dom";

import { stripLocale } from "@/src/functions/i18n/locale.function";

/**
 * The pages whose first screen holds a hero frame drawn in the Geist faces (500, 700, Mono 400):
 * without the preload a late Geist moved the frame's lines. Measured with the Geist preload
 * removed, scrolling each page top to bottom (layout shift, 1440 px wide; at 390 px every page
 * stayed under 0.002): /product/marketing 0.0258, /product/messaging 0.0141, /product/payments
 * 0.0070. Every other product page, the home page and /sports/football stayed at or under 0.0044.
 * The one place the list lives: add a route here only with a measurement above 0.005.
 */
export const GEIST_ROUTES: readonly string[] = [
  "/product/marketing",
  "/product/messaging",
  "/product/payments",
];

/** Preloads the three Geist files (handed over by the server) on the routes in `GEIST_ROUTES`, in every Latin locale. */
export function GeistPreload({ files }: { files: readonly string[] }) {
  const path = stripLocale(usePathname() ?? "/").replace(/\/$/, "");
  if (!GEIST_ROUTES.includes(path)) return null;
  for (const f of files) {
    preload(f, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }
  return null;
}
