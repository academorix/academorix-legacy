import type { ReactNode } from "react";

import type { BannerClip } from "./model";
import type { BannerFoot } from "./settings-banner";

/*
 * The banner of each settings page. The design lane draws each page's composition and adds it here;
 * a page with no entry renders nothing (no placeholder art). Appearance's live preview (the choice
 * cards' previews) is its banner (B4): `own: true` says so and the slot adds no second strip (B3).
 */

export interface BannerEntry {
  /** The page already opens with its own live preview; that is the banner. */
  own?: boolean;
  composition?: ReactNode;
  foot?: BannerFoot;
  clip?: BannerClip;
}

const REGISTRY: Readonly<Record<string, BannerEntry>> = {
  appearance: { own: true },
};

/** The banner for a settings page, or undefined when it has none (or its own preview is it). */
export function bannerFor(pageId: string | null | undefined): BannerEntry | undefined {
  if (!pageId) return undefined;
  const entry = REGISTRY[pageId];
  return entry && !entry.own && (entry.composition || entry.foot) ? entry : undefined;
}
