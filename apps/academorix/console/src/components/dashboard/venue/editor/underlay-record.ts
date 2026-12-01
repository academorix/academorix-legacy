import type { Segment } from "@academorix/venue-geometry";

/*
 * The browser's own copy of the tracing underlay (E3), so a reload, a crash or a second tab finds the picture
 * and its scale again. Pure helpers: the key, the stored record, and reading one back with every field checked
 * (a record from an older or damaged store is dropped, never trusted). Nothing here is about a person: a
 * picture or a drawing, where it sits, how strong it shows. It never leaves this browser.
 */

/** Size caps, checked before a file is read or a copy is stored. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_DXF_BYTES = 10 * 1024 * 1024;

/** Bumped when the record's shape changes; a record of another version is ignored (then dropped). */
export const UNDERLAY_RECORD_VERSION = 1;

/** The most lines of a drawing a copy keeps (a drawing near the 10 MB cap parses to far fewer). */
const MAX_SEGMENTS = 500_000;
const MAX_NAME = 200;

/** What the plan draws: an `Underlay` minus the object URL, which the browser makes from the file again. */
export interface StoredUnderlay {
  kind: "image" | "dxf";
  name: string;
  blob: Blob | null;
  pixels: [number, number] | null;
  segments: Segment[] | null;
  units: [number, number] | null;
  at: [number, number];
  scale: number;
  opacity: number;
  visible: boolean;
  calibrated: boolean;
}

export interface UnderlayRecord extends StoredUnderlay {
  v: number;
  savedAt: number;
}

/** The key of one venue's copy for one person in one academy; null while either is not known. */
export function underlayKey(
  tenantId: string | null | undefined,
  userId: string | null | undefined,
  venueId: string | null | undefined,
): string | null {
  if (!tenantId || !userId || !venueId) return null;
  return `${tenantId}:${userId}:${venueId}`;
}

/** The person a key names (its middle part), or null for a key with no person (an older or damaged one). */
export function underlayPersonOf(key: string): string | null {
  const parts = key.split(":");
  return parts.length === 3 && parts[1] ? parts[1] : null;
}

/**
 * The stored keys that belong to somebody else: another person's, or no person's. The same person's pictures for any
 * academy are kept (two tabs on two academies are allowed); `userId` unknown deletes them all.
 */
export function underlayKeysOfOthers(
  keys: readonly string[],
  userId: string | null | undefined,
): string[] {
  return keys.filter((k) => !userId || underlayPersonOf(k) !== userId);
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const pair = (v: unknown): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && finite(v[0]) && finite(v[1]);
const sizePair = (v: unknown): v is [number, number] =>
  pair(v) && (v as number[])[0]! > 0 && (v as number[])[1]! > 0;
const isBlob = (v: unknown): v is Blob => typeof Blob !== "undefined" && v instanceof Blob;

/** The record to store for what is on the plan, or null when it must not (or cannot) be kept. */
export function toRecord(
  u: {
    kind: "image" | "dxf";
    name: string;
    blob?: Blob | null;
    pixels: [number, number] | null;
    segments: Segment[] | null;
    units: [number, number] | null;
    at: [number, number];
    scale: number;
    opacity: number;
    visible: boolean;
    calibrated: boolean;
  },
  now: number,
): UnderlayRecord | null {
  if (u.kind === "image") {
    if (!isBlob(u.blob) || u.blob.size === 0 || u.blob.size > MAX_IMAGE_BYTES) return null;
    if (!sizePair(u.pixels)) return null;
  } else if (!u.segments?.length || u.segments.length > MAX_SEGMENTS || !sizePair(u.units)) {
    return null;
  }
  const out: UnderlayRecord = {
    v: UNDERLAY_RECORD_VERSION,
    savedAt: now,
    kind: u.kind,
    name: u.name.slice(0, MAX_NAME),
    blob: u.kind === "image" ? (u.blob ?? null) : null,
    pixels: u.kind === "image" ? u.pixels : null,
    segments: u.kind === "dxf" ? u.segments : null,
    units: u.kind === "dxf" ? u.units : null,
    at: [u.at[0], u.at[1]],
    scale: u.scale,
    opacity: u.opacity,
    visible: u.visible,
    calibrated: u.calibrated,
  };
  return pair(out.at) && finite(out.scale) && out.scale > 0 ? out : null;
}

/** A stored record read back, every field checked; null for anything that is not a record of this version. */
export function fromRecord(raw: unknown): StoredUnderlay | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== UNDERLAY_RECORD_VERSION) return null;
  if (r.kind !== "image" && r.kind !== "dxf") return null;
  if (typeof r.name !== "string") return null;
  if (!pair(r.at) || !finite(r.scale) || r.scale <= 0) return null;
  if (!finite(r.opacity) || typeof r.visible !== "boolean" || typeof r.calibrated !== "boolean")
    return null;
  const base = {
    name: r.name.slice(0, MAX_NAME),
    at: [r.at[0], r.at[1]] as [number, number],
    scale: r.scale,
    opacity: Math.min(1, Math.max(0.1, r.opacity)),
    visible: r.visible,
    calibrated: r.calibrated,
  };
  if (r.kind === "image") {
    if (!isBlob(r.blob) || r.blob.size === 0 || r.blob.size > MAX_IMAGE_BYTES) return null;
    if (!sizePair(r.pixels)) return null;
    return {
      ...base,
      kind: "image",
      blob: r.blob,
      pixels: [r.pixels[0], r.pixels[1]],
      segments: null,
      units: null,
    };
  }
  if (!Array.isArray(r.segments) || !r.segments.length || r.segments.length > MAX_SEGMENTS)
    return null;
  for (const s of r.segments) {
    if (!Array.isArray(s) || s.length !== 4 || !s.every(finite)) return null;
  }
  if (!sizePair(r.units)) return null;
  return {
    ...base,
    kind: "dxf",
    blob: null,
    pixels: null,
    segments: r.segments as Segment[],
    units: [r.units[0], r.units[1]],
  };
}
