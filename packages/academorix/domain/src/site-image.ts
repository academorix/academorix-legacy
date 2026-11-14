// ─────────────────────── academy website images (sites revamp, 14 Nov 2026) ───────────────────────
//
// A picture on an academy website: the hero, a text section's side image, the gallery, and a coach's
// approved official photo. Shape agreed in the revamp's content contract; the marketing service
// stores it in the site document, platform/files keeps the bytes (purpose `site_image`), and the
// public sees only `PublicSiteImage` through `GET /sites/image` (a short-lived signed URL of the
// EXIF-free variant). An image that shows athletes is public only while every tagged athlete has
// photo consent; untagged children are not allowed.

import type { SiteText } from "./site";

/** Who is in a picture, declared by the editor at upload (audited). */
export type SiteImagePeople = "none" | "staff" | "athletes";

export const SITE_IMAGE_PEOPLE = [
  "none",
  "staff",
  "athletes",
] as const satisfies readonly SiteImagePeople[];

/** Widths of the derived variants the site may ask for. */
export const SITE_IMAGE_WIDTHS = [480, 960, 1600] as const;

export interface SiteImageFocal {
  /** 0..1 from the start edge. */
  x: number;
  /** 0..1 from the top. */
  y: number;
}

/** A picture as the draft and the published document store it. */
export interface SiteImage {
  /** Opaque per site (`img_…`, or `stf_…` for a coach's official photo): names the stored file. */
  key: string;
  /** Describes the scene in each language; never names a child. */
  alt: SiteText;
  people: SiteImagePeople;
  /** Internal only (never public): the athletes tagged when `people` is "athletes" (`ath_…`). */
  athletes?: string[];
  focal?: SiteImageFocal;
}

/** What leaves the API for a picture. */
export interface PublicSiteImage {
  key: string;
  alt: SiteText;
  width: number;
  height: number;
  focal?: SiteImageFocal;
}

/** `img_` or `stf_` followed by 8 to 40 URL-safe characters. */
export const SITE_IMAGE_KEY = /^(?:img|stf)_[A-Za-z0-9_-]{8,40}$/;

export const isSiteImageKey = (v: unknown): v is string =>
  typeof v === "string" && SITE_IMAGE_KEY.test(v);
