import type { PublicSiteSection } from "@academorix/domain";
import type { ReactNode } from "react";

import { V2Section } from "@/components/v2/site";

import type { SiteCtx } from "../ctx";
import { Hero } from "./hero";

/*
 * One section of a revamped page, by kind. Each kind is drawn by its own component in this folder
 * (canvas SiteSectionsText / SiteSectionsLive and the page boards). A kind not rebuilt yet falls
 * back to the Stage 1 renderer until its new component lands; the fallback goes when the last
 * kind is rebuilt (then components/v2 is deleted).
 */
export function SiteSection({
  s,
  ctx,
  first,
}: {
  s: PublicSiteSection;
  ctx: SiteCtx;
  /** The page's first section: its heading is the page's h1. */
  first: boolean;
}): ReactNode {
  switch (s.kind) {
    case "hero":
      return <Hero ctx={ctx} first={first} s={s} />;
    default:
      return <V2Section ctx={ctx} first={first} s={s} />;
  }
}
