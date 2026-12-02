/*
 * Shared wire types of the Oversight contract.
 *
 * Privacy is part of the contract, not of a screen: a figure about children arrives already
 * suppressed, banded or refused by the server (apps/academorix/docs/src/internal/specs/oversight-api.md, "Privacy levels").
 * A screen prints what arrives and never works out "Fewer than 6" itself.
 */

import type { SportKey as DomainSportKey } from "@academorix/domain";

/** `2026-11-14` */
export type IsoDate = string;
/** `2026-11-14T16:40:00+04:00` */
export type IsoDateTime = string;
/** `16:40` (24 hour, the authority's time zone). */
export type ClockTime = string;

/**
 * A name the authority keeps in its languages, keyed by language tag (`en`, `ar`, `pt` …).
 * English is always there; another language is absent when none was entered.
 */
export interface LocalizedText {
  en: string;
  [language: string]: string;
}

/**
 * A sentence the server chose, as a key of the app's catalogue with its values. The server never
 * sends wording: the app has the words in every language, and fills the authority's terms in.
 * A value is a number, a date or a reference; never a name of a child.
 */
export interface TextRef {
  key: string;
  params?: Readonly<Record<string, string | number>>;
}

/**
 * A count of children. Under the floor (6) the server sends `suppressed` with `floor`; the next
 * smallest cell of the row or column is sent as `secondary`, so a total can never give it away.
 */
export type Count =
  | { kind: "value"; n: number }
  | { kind: "suppressed"; reason: "floor" | "secondary" };

/**
 * A rate about children. Sent as `tooFew` when its base is under the profile's rate base, and
 * also when the rate would give a hidden count back: the part, or the rest of the base, is under
 * the floor, or the cell it describes was hidden by secondary suppression.
 */
export type Rate = { kind: "value"; pct: number; base: number } | { kind: "tooFew" };

/**
 * A safety count for one academy. Everyone outside the authority's safeguarding role receives a
 * band around the authority's own floor (`none`, `under` the floor, `atLeast` the floor); the
 * safeguarding role receives the exact count (a count of alerts, never of cases).
 */
export type BandedCount =
  | { kind: "band"; band: "none" | "under" | "atLeast"; floor: number }
  | { kind: "exact"; n: number };

/** A cursor page (lists are cursor-paginated; `limit` ≤ 100). */
export interface Page<T> {
  items: readonly T[];
  /** Opaque. Absent on the last page. */
  nextCursor?: string;
  /** Rows matching the query across all pages. */
  total: number;
}

export interface PageQuery {
  cursor?: string;
  /** 1 to 100; the server's default is 25. */
  limit?: number;
}

/** Writes carry an idempotency key; a replay returns the first result. */
export interface Idempotent {
  idempotencyKey: string;
}

/**
 * The concurrency token of an edit-like write. A read that shows an editable record carries its
 * `revision` (opaque; it changes on every write to the record). The write sends it back as
 * `revision` (the HTTP adapter also sends it as `If-Match`). When it is not the record's current
 * one the answer is `aborted` with reason `stale_revision` and nothing is written. Absent means
 * "whatever is current".
 */
export interface Revisioned {
  revision?: string;
}

/** When a set of figures was worked out, and whether some of it is older. */
export interface AsOf {
  /** The nightly run (02:00) or the live counter tick the figures come from. */
  at: IsoDateTime;
  /** Academies whose last figures are older than `at` (their figures stay in the totals). */
  lateAcademies: number;
}

/**
 * One level of the jurisdiction's geography. Level 1 is the widest below the whole jurisdiction.
 * The contract names no place and no kind of place: every authority brings its own levels and
 * their words in its profile.
 */
export interface AdminLevel {
  level: number;
  label: LocalizedText;
  labelPlural: LocalizedText;
}

/** A place in that geography. Maps, figures and suppression work on areas. */
export interface AdminArea {
  id: string;
  level: number;
  /** `null` at level 1. */
  parentId: string | null;
  name: LocalizedText;
  /** Where the area's marker sits on the map (a town centre, never a home). */
  centre: LngLat;
}

/**
 * A unit of the authority's own organisation. It covers areas, and an authority may reorganise
 * its offices without the geography changing.
 */
export interface Office {
  id: string;
  name: LocalizedText;
  /** The areas this office covers, at any level (an area includes everything under it). */
  areaIds: readonly string[];
}

/**
 * A sport key: exactly the keys of the `@academorix/domain` sport registry (`SPORTS`), the last
 * of which, `generic`, stands for every sport without a registry entry of its own. The type is the
 * domain's own, so it cannot drift; `SPORT_KEYS` (`../core/sports.ts`) is its list at run time and a
 * test holds the two together. Wording comes from the catalogue (`oversight.sport.<key>`, fifteen
 * languages) with the registry's name as the fallback; the sport's own words (`terminology`) are
 * the domain's and never copied here.
 */
export type SportKey = DomainSportKey;

export type AgeBand = "u8" | "8_11" | "12_15" | "16_17";

export type Band = "meets" | "improving" | "below" | "provisional" | "none";

export type LicenceStatus =
  | "licensed"
  | "conditions"
  | "expiring"
  | "lapsed"
  | "paused"
  | "suspended"
  | "revoked"
  | "applicant";

export type ReportsThrough = "academorix" | "portal" | "import";

export type AlertLevel = "serious" | "warning" | "info";

export type InspectionKind = "planned" | "unannounced" | "follow_up" | "renewal" | "thematic";

export type InspectionStatus = "planned" | "next" | "on_site" | "done" | "cancelled";

export type FindingSeverity = "critical" | "major" | "minor";

/** `[longitude, latitude]`. A place (a branch, a town centre), never a home. */
export type LngLat = readonly [number, number];

/** How academies of a place split by band (for a cluster ring, a bands bar). */
export interface BandMix {
  meets: number;
  improving: number;
  below: number;
  provisional: number;
}

/** A short reference to an academy inside another row. */
export interface AcademyRef {
  id: string;
  name: LocalizedText;
}

/**
 * How an adult is drawn: their approved official photo, or a drawn character picked from their
 * stable id (`seed`, one per person: the same person is the same face on every screen). Never a
 * child (a child has no picture and no name in this contract).
 *
 * A `photo`'s `src` is a path the app can load as an image. The fixture answers a path under
 * `/people/`; a real backend answers a short-lived signed URL from the files service, never a
 * public URL, and `photo` only for a photo that was approved. A `drawn` picture has no file of
 * its own: the app picks the character from `seed` (`characterIndex`), so it never carries the
 * verified mark.
 */
export type PersonPicture =
  | {
      kind: "photo";
      /** The person's stable id: the drawn character they get while no photo is approved. */
      seed: string;
      src: string;
      /** It is the approved official photo, so the small verified mark is drawn. */
      verified: boolean;
    }
  | { kind: "drawn"; seed: string };

/** An official named on their own authority's screens (adults only). */
export interface OfficialRef {
  id: string;
  name: LocalizedText;
  /** Two letters, for text-only places (an export, a file name). */
  initials: string;
  /** How the person is drawn. Absent only for a person the server could not place: initials. */
  picture?: PersonPicture;
}
