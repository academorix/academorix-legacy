/**
 * Share links — a public, expiring, revocable link to a SNAPSHOT of one achievement
 * (a player card, an award, a goal achieved, a match result). The link opens the landing's
 * `/s/<token>` page (and the app, through universal links, when it is installed), which shows
 * the snapshot with its own Open Graph card, so WhatsApp / iMessage / X render a rich preview.
 *
 * The snapshot is built by the SERVER from the owning record, and holds only the fields a
 * stranger may see:
 * - a minor is named by first name + last initial ("Omar K."), never the full name; a shared
 *   player card by the first name alone ("Omar", ACA-3607, `cardShareName`);
 * - never a location — no branch, venue, group, school or academy address (an academy's name
 *   can carry a place, so it is included only for an adult's own share);
 * - no photo: the public page draws the branded card, never the athlete's picture;
 * - sharing needs the athlete's photo consent; a minor can't create a link — a guardian (or
 *   staff) shares on their behalf.
 *
 * Tokens are opaque (≥128 bits of randomness, base64url), unguessable, expire (30 days by
 * default) and can be revoked by whoever created them or by academy staff. A token that is
 * unknown, expired or revoked answers `null` from `publicShare` — never a reason.
 *
 * Served by the `development` Encore service (card / award / goal); `match` is part of the
 * contract for the competition service. The fixture adapter implements the same rules.
 */
import type { Id, Iso, SportKey } from "@academorix/domain";

import type { Idempotent } from "../idempotency";

/** What a link shares. */
export type ShareKind = "card" | "award" | "goal" | "match";

/** The locale the snapshot's words were written in (the sharer's app language). */
export type ShareLocale = "en" | "ar" | "ru";

/** The brand accent of the public card: volt, or a programme tint of the sport. */
export type ShareAccent =
  | "volt"
  | "team"
  | "aquatic"
  | "individual"
  | "combat"
  | "community"
  | "youth"
  | "academic"
  | "elite";

/**
 * The public snapshot behind a token — exactly what `/s/<token>` renders, and nothing else.
 * Every string is final display text in `locale` (the page adds only its own chrome).
 */
export interface ShareSnapshot {
  kind: ShareKind;
  locale: ShareLocale;
  /**
   * "Omar K." for a minor ("Omar" on a card share); an adult's own share may carry the full
   * name. `null` for a team
   * share (a match result names teams, not children).
   */
  displayName: string | null;
  sportKey: SportKey | null;
  /** "Football", "Swimming" — the sport's display name in `locale`. */
  sportName: string | null;
  /** The one-line headline: "Player of the Month", "Goal achieved", "Won 3–1". */
  headline: string;
  /** A short second line: "Overall 78", "Gold · September 2026", "20 m sprint under 3.4 s". */
  detail: string | null;
  /** Academy display name — only on an adult's own share; `null` for a minor. */
  academyName: string | null;
  /** When the achievement happened (not when the link was made). */
  achievedOn: Iso;
  accent: ShareAccent;
  /** When the link stops working. */
  expiresAt: Iso;
}

/** A created link. `url` is the landing's `/s/<token>` (or `/ar/s/<token>`). */
export interface ShareLink {
  token: string;
  url: string;
  expiresAt: Iso;
  /** The text the share sheet pre-fills (headline, detail, "Made with Academorix"). */
  text: string;
  snapshot: ShareSnapshot;
}

/** The subject of a new link, by kind. */
export type ShareSubject =
  | { kind: "card"; athleteId: Id<"athlete">; sportKey: SportKey }
  | { kind: "award"; awardId: Id<"award"> }
  | { kind: "goal"; goalId: Id<"goal"> }
  | { kind: "match"; matchId: string; teamId: Id<"team"> };

export interface SharesApi {
  /**
   * `POST /development/shares` — creates a link for one achievement. `failed_precondition`
   * without photo consent, for a revoked award, a goal that isn't achieved, or when the
   * caller is the minor themself (a guardian shares on their behalf); `not_found` for a
   * subject the caller can't see.
   */
  createShareLink(
    input: Idempotent & ShareSubject & { locale: ShareLocale; ttlDays?: number },
  ): Promise<ShareLink>;
  /** `POST /development/shares/revoke` — the creator or academy staff. Idempotent. Token in the body. */
  revokeShareLink(input: Idempotent & { token: string }): Promise<{ revoked: true }>;
  /**
   * `POST /public/shares/view` — no auth; the token in the body. The snapshot, or `null` for an unknown, expired
   * or revoked token (indistinguishable on purpose).
   */
  publicShare(token: string): Promise<ShareSnapshot | null>;
}
