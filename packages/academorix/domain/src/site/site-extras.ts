// ───────────── the Website editor's extra boards (canvas EditorSchedule, EditorTypeInvoice, EditorEmbedBlocks) ─────────────
//
// - Scheduled publishing: the wire of `GET/PUT/DELETE /marketing/site/v2/schedule`. A schedule
//   publishes the draft as it was when scheduled; later changes wait unless the person includes
//   them. Times are whole minutes, in the future, within 90 days, shown in Dubai time (GST).
// - Type pairings: the four vetted heading / text pairings, inside the font budget. Arabic always
//   uses Changa and Tajawal, Russian Roboto, whatever is chosen.
// - Blocks from other services: links only, drawn by us. Embed code is recognised and refused
//   with what to paste instead (no outside script ever runs on an academy's site).
//
// Pure: no I/O.

import type { SiteChanges } from "./site-v2";

// --- scheduled publishing -------------------------------------------------------------------------

/** How many changes a change list holds (pages, sections, settings), as the editor counts them. */
export const siteChangeCount = (c: SiteChanges): number =>
  [c.pages, c.sections].reduce(
    (n, l) => n + l.added.length + l.removed.length + l.changed.length,
    0,
  ) + c.settings.length;

/** The academy's wall clock for schedules (the board: "Dubai time (GST)"). UTC+4, no daylight saving. */
export const SITE_SCHEDULE_ZONE = "Asia/Dubai";
const GST_OFFSET_MIN = 4 * 60;
/** How far ahead a publish may be set. */
export const SITE_SCHEDULE_MAX_DAYS = 90;
/** How soon: at least this many minutes from now. */
export const SITE_SCHEDULE_MIN_LEAD_MIN = 2;

/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SiteScheduleStatus = "scheduled" | "published" | "cancelled" | "failed";
/** Why a schedule could not run: the website was taken offline, or it failed for another reason. */
export type SiteScheduleFailure = "offline" | "error";

export interface SiteScheduleWire {
  /** `sps_…` */
  id: string;
  status: SiteScheduleStatus;
  /** ISO instant the publish runs (whole minute). */
  runAt: string;
  /** The draft version it publishes (as it was when scheduled or last included). */
  draftVersion: number;
  /** Changes in the publish (`changeCount` of what it will publish against what was live). */
  changes: number;
  setAt: string;
  /** Who set it (a name as identity has it now; never stored); null when unknown. */
  setBy: string | null;
  setById: string;
  /** When it ran or failed. */
  ranAt: string | null;
  failure: SiteScheduleFailure | null;
  /** Owners and admins were emailed about a failure. */
  emailed: boolean;
}

export interface SiteScheduleViewWire {
  /** The schedule that is waiting, or the last one that ran, failed or was cancelled. */
  schedule: SiteScheduleWire | null;
  /**
   * The draft changed after scheduling: this many changes are not in the publish (0 when none or
   * nothing is waiting).
   */
  drift: number;
  /** The last schedules, newest first (the Activity rows: set, ran, couldn't run). */
  history: SiteScheduleWire[];
}

/** "2026-11-16" + "08:00" in Dubai time → the instant, or null when either is malformed. */
export function siteScheduleInstant(date: string, time: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!d || !t) return null;
  const [y, mo, da] = [Number(d[1]), Number(d[2]), Number(d[3])];
  const ms = Date.UTC(y, mo - 1, da, Number(t[1]), Number(t[2])) - GST_OFFSET_MIN * 60_000;
  const back = new Date(ms + GST_OFFSET_MIN * 60_000);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== da)
    return null;
  return new Date(ms);
}

/** The instant as Dubai date and time strings ("2026-11-16", "08:00"). */
export function siteScheduleWall(at: Date): { date: string; time: string } {
  const g = new Date(at.getTime() + GST_OFFSET_MIN * 60_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${g.getUTCFullYear()}-${p(g.getUTCMonth() + 1)}-${p(g.getUTCDate())}`,
    time: `${p(g.getUTCHours())}:${p(g.getUTCMinutes())}`,
  };
}

/** Why a run time is refused, or null: a whole minute, at least 2 minutes ahead, within 90 days. */
export function siteScheduleProblem(at: Date, now: Date = new Date()): string | null {
  if (Number.isNaN(at.getTime())) return "Choose a date and time";
  if (at.getUTCSeconds() !== 0 || at.getUTCMilliseconds() !== 0)
    return "Choose a time in whole minutes";
  if (at.getTime() < now.getTime() + SITE_SCHEDULE_MIN_LEAD_MIN * 60_000)
    return "Choose a time at least 2 minutes from now";
  if (at.getTime() > now.getTime() + SITE_SCHEDULE_MAX_DAYS * 86_400_000)
    return "Choose a time within the next 90 days";
  return null;
}

// --- type pairings ---------------------------------------------------------------------------------

/** Spelled out for Encore. sport: slanted capitals; clean: upright headings; plain: Barlow only; modern: Geist headings. */
export type SiteTypePairing = "sport" | "clean" | "plain" | "modern";
export const SITE_TYPE_PAIRINGS = [
  "sport",
  "clean",
  "plain",
  "modern",
] as const satisfies readonly SiteTypePairing[];
export const isSiteTypePairing = (v: unknown): v is SiteTypePairing =>
  typeof v === "string" && (SITE_TYPE_PAIRINGS as readonly string[]).includes(v);

/** The pairing a preset starts with when none is chosen (Bold: Sport; Clean and Night: Clean). */
export const defaultTypePairing = (preset: string): SiteTypePairing =>
  preset === "bold" ? "sport" : "clean";

// --- blocks from other services --------------------------------------------------------------------

/** Spelled out for Encore. */
export type SiteEmbedKind = "video" | "download" | "map" | "social";
export const SITE_EMBED_KINDS = [
  "video",
  "download",
  "map",
  "social",
] as const satisfies readonly SiteEmbedKind[];

/** Pasted embed code (an iframe, a script, any tag) instead of a link. */
export function looksLikeEmbedCode(input: string): boolean {
  const s = input.trim().toLowerCase();
  return (
    /<\s*(iframe|script|embed|object|blockquote|div|video|style|link)\b/.test(s) ||
    s.startsWith("<")
  );
}

/** A video the block can show: YouTube or Vimeo, by its id. */
export interface SiteVideoRef {
  service: "youtube" | "vimeo";
  id: string;
}

/** Reads a YouTube or Vimeo link (watch, short, share, embed, shorts), or null. */
export function parseVideoLink(input: string): SiteVideoRef | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\.|^m\./, "");
  const yt = /^[A-Za-z0-9_-]{11}$/;
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const v = u.searchParams.get("v");
    if (u.pathname === "/watch" && v && yt.test(v)) return { service: "youtube", id: v };
    const m = /^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})$/.exec(u.pathname);
    return m ? { service: "youtube", id: m[1]! } : null;
  }
  if (host === "youtu.be") {
    const id = u.pathname.slice(1);
    return yt.test(id) ? { service: "youtube", id } : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const m = /^\/(?:video\/)?(\d{6,12})$/.exec(u.pathname);
    return m ? { service: "vimeo", id: m[1]! } : null;
  }
  return null;
}

/** A social post the link card accepts: Instagram, Facebook, X, TikTok, LinkedIn post links. */
export function isSocialPostLink(input: string): boolean {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return false;
  }
  if (u.protocol !== "https:") return false;
  const host = u.hostname.replace(/^www\.|^m\./, "");
  return (
    (host === "instagram.com" && /^\/(p|reel)\/[A-Za-z0-9_-]+\/?$/.test(u.pathname)) ||
    (host === "facebook.com" && /\/(posts|videos|photos)\//.test(u.pathname)) ||
    ((host === "x.com" || host === "twitter.com") &&
      /^\/[A-Za-z0-9_]+\/status\/\d+$/.test(u.pathname)) ||
    (host === "tiktok.com" && /^\/@[A-Za-z0-9_.]+\/video\/\d+$/.test(u.pathname)) ||
    (host === "linkedin.com" && /^\/(posts|feed\/update)\//.test(u.pathname))
  );
}

/** A maps link the map button may open: Google, Apple or OpenStreetMap, https only. */
export function isMapLink(input: string): boolean {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return false;
  }
  if (u.protocol !== "https:") return false;
  const host = u.hostname.replace(/^www\./, "");
  return (
    host === "maps.app.goo.gl" ||
    host === "goo.gl" ||
    ((host === "google.com" || host === "maps.google.com") && u.pathname.startsWith("/maps")) ||
    host === "maps.apple.com" ||
    host === "openstreetmap.org"
  );
}

/** Why a block's link is refused (the field's error), or null. */
export function embedLinkProblem(kind: SiteEmbedKind, input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  if (looksLikeEmbedCode(s))
    return kind === "video"
      ? "That looks like embed code. Paste the video's own link instead."
      : "That looks like embed code. Paste the link instead.";
  if (kind === "video" && !parseVideoLink(s)) return "Paste a YouTube or Vimeo link.";
  if (kind === "social" && !isSocialPostLink(s)) return "Paste the link to one post.";
  if (kind === "map" && !isMapLink(s))
    return "Paste a Google Maps, Apple Maps or OpenStreetMap link.";
  return null;
}
