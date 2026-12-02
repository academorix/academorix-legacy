"use client";

import { cn } from "@heroui/styles";
import { useSyncExternalStore, type ComponentPropsWithoutRef } from "react";

/**
 * The page's inverse stage, the product section (PAGE-TYPES 18): a panel in the opposite tone of
 * the page. Night on a light page, Paper on a dark page. The theme lives on `<html>` (next-themes,
 * `attribute="class"`), so a stage cannot know it on the server: it is drawn Night first, and once
 * mounted it reads the class and turns to Paper when the page is dark. It declares its tone
 * (`data-tone`), which the top stack's glass reads (shell/top-stack.tsx), so the stuck header and
 * sub-nav follow the stage under them. Layout (the panel, 24 px around it, 24 px corners)
 * is `[data-ld-stage]` in src/styles/land.css.
 *
 * `hold` keeps the stage Night on a dark page too (it never turns to Paper): the product screens
 * inside are drawn from the stage's own tone, and a Paper stage on a dark page was a bright box
 * with mixed-theme screens in it (ACA-2821). A held stage marks itself `data-ld-hold`, and the
 * page's own sheet draws it as a lifted panel with a hairline on a dark page (src/styles/land/
 * orgs.css); on a light page it is the same Night stage as one without `hold`. Its `data-tone` is
 * always dark.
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
  hold,
  ...rest
}: ComponentPropsWithoutRef<"section"> & {
  /** Stay Night on a dark page instead of turning to Paper (a stage that holds product screens). */
  hold?: boolean;
}) {
  const pageDark = useSyncExternalStore(subscribe, pageIsDark, serverSnapshot);
  // the opposite tone of the page, unless the stage holds Night
  const dark = hold ? false : pageDark;
  return (
    <section
      {...rest}
      className={cn("ld-band", dark ? "light" : "dark", className)}
      data-ld-hold={hold ? "" : undefined}
      data-ld-stage="inverse"
      data-tone={dark ? "light" : "dark"}
    >
      {children}
    </section>
  );
}
