import { createHash, randomBytes, randomInt } from "node:crypto";

import {
  pairingCodeFrom,
  RECORDER_CREDENTIAL_PREFIX,
  RECORDER_NAME_MAX,
  type CameraSession,
} from "@academorix/domain";

import type { RateLimitRule } from "../../../../../../platform/service-kit/rate-limit";

/*
 * The venue recorder's server-side pure helpers (ACA-2832): its rate-limit rules, secrets and their hashes, which
 * spaces a camera watches, and checks on what a box sends. No Encore, no database: unit-tested in
 * recorder-rules.test.ts.
 */

/**
 * Pairing attempts per network: a box types a code a few times at most. Sliding, so no burst of twice the allowance
 * across a window boundary. `pairRecorder` counts it fail-closed (no pairing while the counter can't be read).
 */
export const PAIR_PER_NETWORK: RateLimitRule = {
  bucket: "recorder-pair-net",
  max: 10,
  windowMs: 10 * 60_000,
  sliding: true,
};
/** Pairing attempts across the platform: a ceiling on guessing (codes are 2.4 × 10⁸ and live 10 minutes). */
export const PAIR_GLOBAL: RateLimitRule = {
  bucket: "recorder-pair-all",
  max: 300,
  windowMs: 60_000,
};
/** Requests per recorder: a poll every 30 seconds and its uploads fit well under this. */
export const PER_RECORDER: RateLimitRule = { bucket: "recorder-calls", max: 120, windowMs: 60_000 };

/** Hex SHA-256 of a secret (a normalised pairing code or a recorder credential): the only form ever stored. */
export function keyHash(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

/** A fresh pairing code from the CSPRNG. */
export function newPairingCode(): string {
  return pairingCodeFrom((max) => randomInt(max));
}

/** A fresh recorder credential: `rec_` + 32 random bytes in base64url (43 characters). */
export function newRecorderCredential(): string {
  return `${RECORDER_CREDENTIAL_PREFIX}${randomBytes(32).toString("base64url")}`;
}

/** The academy's words for a recorder or a camera, trimmed; null when empty or too long. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim().replace(/\s+/g, " ");
  if (!t || t.length > RECORDER_NAME_MAX) return null;
  return t;
}

/** A word from the box (a camera's make or model): printable, at most 60 characters, else null. */
export function cleanDeviceWord(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.replace(/[^\p{L}\p{N} ._()/+-]/gu, "").trim();
  return t ? t.slice(0, 60) : null;
}

/** A device key from the box: 64 lower-case hex characters (its SHA-256 of the camera's ONVIF address). */
export function isDeviceKey(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
}

/** A file's SHA-256 as the box sends it: 64 lower-case hex characters. */
export const isSha256 = isDeviceKey;

/** A software version word ("1.2.0"), at most 40 characters, else null. */
export function cleanVersion(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  return /^[0-9A-Za-z.+_-]{1,40}$/.test(t) ? t : null;
}

/** A non-negative whole number from the box, else 0 (a report never fails on a bad count). */
export function count(raw: unknown, max = Number.MAX_SAFE_INTEGER): number {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 0 ? Math.min(raw, max) : 0;
}

interface Place {
  id: string;
  kind: string;
  parentId: string | null;
}

/** The ancestors of a place, nearest first, stopping at a loop (a broken tree never hangs a request). */
export function ancestorsOf(places: readonly Place[], id: string): string[] {
  const byId = new Map(places.map((p) => [p.id, p]));
  const out: string[] = [];
  const seen = new Set<string>([id]);
  let at = byId.get(id)?.parentId ?? null;
  while (at && !seen.has(at)) {
    out.push(at);
    seen.add(at);
    at = byId.get(at)?.parentId ?? null;
  }
  return out;
}

/** Whether `id` is a space under the venue `venueId` (any depth): not the venue itself and never a coach lane. */
export function isSpaceUnder(places: readonly Place[], venueId: string, id: string): boolean {
  const p = places.find((x) => x.id === id);
  if (!p || p.kind === "coach" || p.kind === "venue" || p.id === venueId) return false;
  return ancestorsOf(places, id).includes(venueId);
}

/**
 * The places a camera watching `spaceId` covers for a session: the space, every place above it (booking a parent
 * books its children, so a session on the whole pitch or the whole venue is in view) and every place under it (a
 * session on half the pitch is in view of the pitch's camera). Coach lanes never.
 */
export function watchedSpaceIds(places: readonly Place[], spaceId: string): Set<string> {
  const out = new Set<string>([spaceId, ...ancestorsOf(places, spaceId)]);
  for (const p of places)
    if (p.kind !== "coach" && ancestorsOf(places, p.id).includes(spaceId)) out.add(p.id);
  return out;
}

/** The session of this id among those read, as the camera rules see it, or null. */
export function sessionById(sessions: readonly CameraSession[], id: string): CameraSession | null {
  return sessions.find((s) => s.id === id) ?? null;
}

/** Whether a time from the box is a real instant within a day of the server's clock (anything else is refused). */
export function plausibleInstant(raw: unknown, now: number, pastDays = 31): raw is string {
  if (typeof raw !== "string") return false;
  const t = Date.parse(raw);
  return Number.isFinite(t) && t <= now + 86_400_000 && t >= now - pastDays * 86_400_000;
}
