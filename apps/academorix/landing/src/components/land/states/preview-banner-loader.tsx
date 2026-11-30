"use client";

/**
 * The preview bar, fetched only when it is drawn (a draft being previewed): it reads the
 * visual-editing environment, a heavy client library no visitor's page may ship (see
 * `src/components/sanity/draft-tools.tsx`). A plain `import()` after mount, never a static import.
 */
import { useEffect, useState, type ComponentType } from "react";

import type { StatesCopy } from "@/src/constants/marketing/content/schema/site.constant";

import type { Previewer } from "./preview-banner";

type Props = { copy: StatesCopy["preview"]; editor?: Previewer };

export function PreviewBannerLoader(props: Props) {
  const [Bar, setBar] = useState<ComponentType<Props> | null>(null);
  useEffect(() => {
    let live = true;
    void import("./preview-banner").then((m) => {
      if (live) setBar(() => m.PreviewBanner);
    });
    return () => {
      live = false;
    };
  }, []);
  return Bar ? <Bar {...props} /> : null;
}
