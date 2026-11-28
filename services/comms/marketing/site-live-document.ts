import {
  isSiteV2,
  safePublicSiteView,
  upgradeSite,
  type PublicSiteDocument,
  type SiteDocument,
  type SiteDocumentV2,
  type SiteImageLookup,
  type SitePublicExtras,
} from "@academorix/domain";

/*
 * Which copy of an academy's website a caller gets (pure), kept apart from site.ts so the public
 * paths that read it (pictures, downloads, news) and site.ts's own resolve share it without an
 * import cycle.
 */

export interface LiveRow {
  published: SiteDocument | SiteDocumentV2 | null;
  published_at: Date | string | null;
  published_renderer: string | null;
  classic_published: SiteDocument | null;
}

/**
 * Which document a caller gets (pure; exported for tests). A caller that can't render v2 (an
 * older or rolled-back Worker: no `accept=v2`) is served the classic copy: the v1 published
 * document, or the last classic one kept when the academy moved to v2, else nothing. A caller
 * that can gets the v2 public view when the live copy is v2 or was published for the v2 renderer
 * — re-checked under today's safety rules, failing parts dropped (F4).
 */
export function liveDocument(
  r: LiveRow,
  acceptV2: boolean,
  /** What the service vouches for now: pictures, downloads, the app (none: fail closed). */
  look: { images?: SiteImageLookup; extras?: SitePublicExtras } = {},
):
  | { site: SiteDocument; v2: false }
  | { site: PublicSiteDocument; v2: true; dropped: string[] }
  | null {
  const p = r.published;
  if (!p) return null;
  const v2 = isSiteV2(p) || r.published_renderer === "v2";
  if (!v2 || !acceptV2) {
    const classic = isSiteV2(p) ? r.classic_published : p;
    return classic ? { site: classic, v2: false } : null;
  }
  const safe = safePublicSiteView(upgradeSite(p), look.images, look.extras);
  return safe ? { site: safe.view, v2: true, dropped: safe.dropped } : null;
}
