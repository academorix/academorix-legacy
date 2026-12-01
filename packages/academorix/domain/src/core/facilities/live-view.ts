/**
 * The coach live view (ACA-2833, Cameras 4; plan "Vision: the full plan" sections 7 and 8; ADR 0081; DPIA
 * `apps/academorix/docs/src/internal/policies/dpia-video-analysis.md` section 9 and the venue recorder addendum section 7): the pure rules the
 * facilities service and the apps share. No I/O here.
 *
 *  - Coaches of the session's team only: never families, never public, never a link sent by message or push.
 *  - A camera can be watched live only while the session in its space is ARMED: recording switched on and the
 *    automatic consent gate (`recordingGate`) arming now (someone checked in, every checked-in athlete with a
 *    filming consent). Any unknown holds.
 *  - A view is a short grant (`LIVE_VIEW_GRANT_MS`) the app renews; every renewal is decided again, so a child
 *    without consent who checks in, the end of the session or a switch going off ends every view within a minute.
 *  - Two ways to watch, venue first: straight from the venue recorder over the venue's own network (a private
 *    address, a one-time ticket the recorder checks with the server), or WebRTC playback (WHEP) from the streaming
 *    provider. Families keep watching over HLS (community live streams); nothing here changes that.
 *  - Ingest to the provider stays SRT or RTMPS: WHIP is never used (it is not recorded by the provider and plays
 *    over WebRTC only; ADR 0034 section 7, decisions CD-21).
 */

import type { RecordingGateDecision } from "./cameras";

/** How long one grant lasts before the app must renew it (and the server decides again). */
export const LIVE_VIEW_GRANT_MS = 2 * 60_000;

/** The app renews a view this often (well inside the grant). */
export const LIVE_VIEW_RENEW_SECONDS = 60;

/** A venue ticket opens one connection to the recorder and only within this time after it was given. */
export const LIVE_VIEW_TICKET_MS = 60_000;

/** The ingest protocols the provider may be fed with (recorded, and playable the provider's way). Never WHIP. */
export type LiveViewIngest = "srt" | "rtmps";
export const LIVE_VIEW_INGEST: readonly LiveViewIngest[] = ["srt", "rtmps"];

/** Whether `protocol` is an allowed ingest protocol. `whip` (and anything else) is refused. */
export function isLiveViewIngest(protocol: unknown): protocol is LiveViewIngest {
  return protocol === "srt" || protocol === "rtmps";
}

/** Whether an ingest address matches its protocol (`srt://…` or `rtmps://…`, nothing else). */
export function liveIngestUrlFits(protocol: LiveViewIngest, url: unknown): boolean {
  if (typeof url !== "string" || url.length > 600) return false;
  try {
    return new URL(url).protocol === `${protocol}:`;
  } catch {
    return false;
  }
}

/** venue: from the recorder over the venue's network; remote: WHEP from the streaming provider. */
export type LiveViewWay = "venue" | "remote";

/** Why a camera can't be watched live now (a word, never a name; counts only). */
export type LiveViewHold =
  /** A switch (the platform kill switch, the academy's cameras switch or its live view switch) is off. */
  | "switched_off"
  /** No session runs in the camera's space now. */
  | "no_session"
  /** The session running now does not have recording switched on. */
  | "recording_off"
  /** The camera's recorder is not reporting, or the camera gives no picture. */
  | "camera_offline"
  /** Nobody is checked in yet. */
  | "nobody_checked_in"
  /** At least one checked-in athlete has no current filming consent. */
  | "consent_missing"
  /** Attendance or consent could not be read: hold rather than guess. */
  | "unknown"
  /** Neither way to watch is available for this camera (no venue address, no provider). */
  | "no_way";

export const LIVE_VIEW_HOLDS: readonly LiveViewHold[] = [
  "switched_off",
  "no_session",
  "recording_off",
  "camera_offline",
  "nobody_checked_in",
  "consent_missing",
  "unknown",
  "no_way",
];

export interface LiveViewFacts {
  /** The platform kill switch, the academy's cameras switch AND its live view switch, read on the server now. */
  switchesOn: boolean;
  /** The session running in the camera's space now, if any. */
  session: { id: string; end: string } | null;
  /** That session has recording switched on. */
  recordingOn: boolean;
  /** The camera's recorder reports and the camera gives a picture. */
  cameraOnline: boolean;
  /** The consent gate for that session, decided now; null when it was not asked (an earlier hold). */
  gate: RecordingGateDecision | null;
  /** The ways open for this camera now, venue first (`liveViewWays`). */
  ways: readonly LiveViewWay[];
}

export type LiveViewDecision =
  | { open: true; sessionId: string; validUntil: string; ways: LiveViewWay[] }
  | { open: false; hold: LiveViewHold };

/**
 * Whether a camera may be watched live now, and until when. Fails closed: the first hold wins, in a fixed order
 * (switches, session, recording switch, camera, consent gate, ways). The caller being a coach of the session's
 * team is the server's check before this (anyone else is told the camera does not exist).
 */
export function liveViewDecision(f: LiveViewFacts, now: number): LiveViewDecision {
  if (!f.switchesOn) return { open: false, hold: "switched_off" };
  if (!f.session) return { open: false, hold: "no_session" };
  const end = Date.parse(f.session.end);
  if (!Number.isFinite(end) || end <= now) return { open: false, hold: "no_session" };
  if (!f.recordingOn) return { open: false, hold: "recording_off" };
  if (!f.cameraOnline) return { open: false, hold: "camera_offline" };
  if (!f.gate) return { open: false, hold: "unknown" };
  if (!f.gate.arm) {
    const hold = f.gate.hold;
    if (hold === "nobody_checked_in" || hold === "consent_missing") return { open: false, hold };
    if (hold === "switched_off" || hold === "no_session" || hold === "recording_off")
      return { open: false, hold };
    return { open: false, hold: "unknown" };
  }
  if (f.gate.sessionId !== f.session.id) return { open: false, hold: "unknown" };
  if (!f.ways.length) return { open: false, hold: "no_way" };
  return {
    open: true,
    sessionId: f.session.id,
    validUntil: liveViewGrantUntil(f.session.end, now),
    ways: [...f.ways],
  };
}

/** A grant ends after `LIVE_VIEW_GRANT_MS` or when the session ends, whichever is first. */
export function liveViewGrantUntil(sessionEnd: string, now: number): string {
  const end = Date.parse(sessionEnd);
  const until = now + LIVE_VIEW_GRANT_MS;
  return new Date(Number.isFinite(end) ? Math.min(end, until) : now).toISOString();
}

/**
 * The ways open for a camera, venue first: the venue way needs a recorder that reports and has said where it
 * serves the live view on the venue's network; the remote way needs a provider (and a recorder that reports, to
 * feed it).
 */
export function liveViewWays(f: {
  recorderOnline: boolean;
  venueUrl: string | null;
  remote: boolean;
}): LiveViewWay[] {
  const out: LiveViewWay[] = [];
  if (f.recorderOnline && f.venueUrl !== null && isVenueLiveUrl(f.venueUrl)) out.push("venue");
  if (f.recorderOnline && f.remote) out.push("remote");
  return out;
}

/** 10/8, 172.16/12 and 192.168/16, by the first two parts of the address. */
const privateV4 = (a: number, b: number): boolean =>
  a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);

/** Whether a host is a private IPv4 address (10/8, 172.16/12, 192.168/16) or a `.local` name. */
export function isVenueNetworkHost(host: string): boolean {
  const h = host.toLowerCase();
  if (/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.local$/.test(h)) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const parts = m.slice(1).map(Number);
  if (parts.some((n) => n > 255)) return false;
  const [a = -1, b = -1] = parts;
  return privateV4(a, b);
}

/**
 * The address a recorder serves the live view at on the venue's network, as it announces it: `https://`, a private
 * address or a `.local` name (never a public address: the live view is never public), an optional port, a path,
 * no user, no query and no fragment. Anything else is refused and the venue way is not offered.
 */
export function isVenueLiveUrl(url: unknown): url is string {
  if (typeof url !== "string" || url.length > 200) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash) return false;
  return isVenueNetworkHost(u.hostname);
}

/** A venue ticket as it is handed out and as the recorder sends it back. */
export const LIVE_TICKET_PREFIX = "lvt_";

export function isLiveTicket(v: unknown): v is string {
  return typeof v === "string" && /^lvt_[A-Za-z0-9_-]{43}$/.test(v);
}

/** Whether a venue ticket may still open a connection (given, unused, inside its time and the grant). */
export function liveTicketUsable(
  t: { expiresAt: string; usedAt: string | null; viewValidUntil: string; viewEnded: boolean },
  now: number,
): boolean {
  if (t.usedAt !== null || t.viewEnded) return false;
  const exp = Date.parse(t.expiresAt);
  const until = Date.parse(t.viewValidUntil);
  return Number.isFinite(exp) && Number.isFinite(until) && now < exp && now < until;
}
