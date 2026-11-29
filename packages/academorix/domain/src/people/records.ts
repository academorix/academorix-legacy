/**
 * Record identity + Activity (spec 056 §14, §16; decisions D8, D10).
 *
 * - The canonical id stays the prefixed public id (`ath_…`). Each record type also has a human
 *   display id — `ATH-000123` — from a per-tenant, per-type sequence, assigned the first time the
 *   record is shown and never reused. It works in URLs (`/r/ATH-000123`), ⌘K and search, and is
 *   what Copy ID copies.
 * - A QR code never carries an id or personal data: it carries a signed, revocable token that
 *   the console resolves back to the record for a signed-in member of the same academy.
 * - Activity (timeline + comments) hangs off the same record types.
 *
 * A coach is a staff record (`stf_…`), so a coach's display id is `STF-…`. A guardian has no row
 * of their own: the record is the guardian's user id (`usr_…`), numbered `GRD-…` per academy —
 * so a `usr_…` id reads as a guardian record wherever a record id is expected (12.28).
 */
import { ID_PREFIX, type IdKind } from "../core/ids";

export const RECORD_TYPES = {
  athlete: { kind: "athlete", code: "ATH" },
  team: { kind: "team", code: "TEM" },
  session: { kind: "event", code: "SES" },
  document: { kind: "document", code: "DOC" },
  invoice: { kind: "invoice", code: "INV" },
  order: { kind: "order", code: "ORD" },
  staff: { kind: "staff", code: "STF" },
  season: { kind: "season", code: "SEA" },
  /** Coach Studio board — its comments sit beside the editor (12.34). */
  board: { kind: "board", code: "BRD" },
  /** Guardian 360 (12.28) — the guardian's user id; Activity and Documents hang off it. */
  guardian: { kind: "user", code: "GRD" },
} as const satisfies Record<string, { kind: IdKind; code: string }>;

export type RecordType = keyof typeof RECORD_TYPES;
export const RECORD_TYPE_KEYS = Object.keys(RECORD_TYPES) as RecordType[];

export const isRecordType = (v: string): v is RecordType => Object.hasOwn(RECORD_TYPES, v);

/** The record type a public id belongs to, from its prefix; null for any other id. */
export function recordTypeOf(publicId: string): RecordType | null {
  const prefix = publicId.split("_")[0];
  return RECORD_TYPE_KEYS.find((t) => ID_PREFIX[RECORD_TYPES[t].kind] === prefix) ?? null;
}

/** `ATH-000123` (six digits, more once a tenant passes 999 999 of one type). */
export function formatDisplayId(type: RecordType, seq: number): string {
  return `${RECORD_TYPES[type].code}-${String(seq).padStart(6, "0")}`;
}

/** Parse a display id typed or pasted anywhere ("ath-123", " ATH-000123 "); null when not one. */
export function parseDisplayId(input: string): { type: RecordType; seq: number } | null {
  const m = /^([A-Za-z]{3})-(\d{1,9})$/.exec(input.trim());
  if (!m) return null;
  const code = m[1]!.toUpperCase();
  const type = RECORD_TYPE_KEYS.find((t) => RECORD_TYPES[t].code === code);
  const seq = Number(m[2]);
  return type && seq > 0 ? { type, seq } : null;
}

// --- Activity ------------------------------------------------------------------------------------

/** The reactions a comment takes (a fixed set: quick to scan, nothing to moderate). */
export const ACTIVITY_REACTIONS = ["👍", "❤️", "🎉", "👀", "✅"] as const;
export type ActivityReaction = (typeof ACTIVITY_REACTIONS)[number];

/** Longest comment body (characters). */
export const ACTIVITY_MAX_BODY = 4000;
/** Most people one comment can mention. */
export const ACTIVITY_MAX_MENTIONS = 20;

/**
 * The user ids mentioned in a body, written as `@[Name](usr_…)` by the composer. The server
 * keeps only those that are mentionable members of the academy.
 */
export function mentionedUserIds(body: string): string[] {
  const ids = [...body.matchAll(/@\[[^\]\n]{1,80}\]\((usr_[A-Za-z0-9]+)\)/g)].map((m) => m[1]!);
  return [...new Set(ids)];
}
