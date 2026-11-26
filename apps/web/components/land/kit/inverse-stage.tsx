"use client";

import { cn } from "@heroui/styles";
import { useSyncExternalStore, type ComponentPropsWithoutRef } from "react";

/**
 * The page's inverse stage, the product section (PAGE-TYPES 18): a panel in the opposite tone of
 * the page. Night on a light page, Paper on a dark page. The theme lives on `<html>` (next-themes,
 * `attribute="class"`), so a stage cannot know it on the server: it is drawn Night first, and once
 * mounted it reads the class and turns to Paper when the page is dark. The class it takes (`.dark`
 * or `.light`) is the one the header's stage-tone detection (shell/stage-tone.ts) already reads, so
 * the stuck header follows the stage under it. Layout (the panel, 24 px around it, 24 px corners)
 * is `[data-ld-stage]` in styles/land.css.
 */
function subscribe(onChange: () => void) {
  const mo = new MutationObserver(onChange);
  mo.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "data-theme"],
  });
  return () => mo.disconnect();
}
// `data-theme="dark"` carries the dark tokens too (land.css 0b), so it counts as a dark page
const pageIsDark = () => {
  const root = document.documentElement;
  return root.classList.contains("dark") || root.dataset.theme === "dark";
};
const serverSnapshot = () => false;

export function InverseStage({
  className,
  children,
  ...rest
}: ComponentPropsWithoutRef<"section">) {
  const dark = useSyncExternalStore(subscribe, pageIsDark, serverSnapshot);
  return (
    <section
      {...rest}
      className={cn("ld-band", dark ? "light" : "dark", className)}
      data-ld-stage="inverse"
    >
      {children}
    </section>
  );
}
