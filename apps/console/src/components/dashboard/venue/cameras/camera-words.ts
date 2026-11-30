import type { RecorderView, VenueCameraState, VenueCameraView } from "@academorix/api";
import { pitchSharePercent, seesWholePitch } from "@academorix/domain";

/*
 * The Cameras page's pure helpers (ACA-2832; board VenueCameras): the chip a camera's state shows (icon + word,
 * never colour alone), which notice the page leads with, and the order cameras are listed in. No React, no i18n
 * calls: the view turns the keys into words. Tested beside (camera-words.test.ts).
 *
 * How much of the pitch a camera sees (ACA-2831, board VenueCameras "sees 78% of the pitch"): the server's share from
 * the camera's pitch marks, worded only when the camera sees part of it (`pitchPart`), and in the offline notice when
 * the session is left recorded by one other camera ("… is recorded from Pitch 1 north only, which sees 78% of the
 * pitch").
 */

export type ChipTone = "default" | "accent" | "success" | "warning" | "danger";
export type ChipIcon = "dot" | "warning" | "pause" | "unreachable";

export interface StateChip {
  tone: ChipTone;
  icon: ChipIcon;
  /** The catalogue key under `console.venueCameras.state.` */
  key:
    | "recording"
    | "connected"
    | "idle"
    | "offline"
    | "offlineNoTime"
    | "unreachable"
    | "unreachableNoTime";
  /** The time the word names ("since 14:20"), when it has one. */
  since: string | null;
}

export function stateChip(state: VenueCameraState, since: string | null): StateChip {
  switch (state) {
    case "recording":
      return { tone: "success", icon: "dot", key: "recording", since: null };
    case "connected":
      return { tone: "accent", icon: "dot", key: "connected", since: null };
    case "idle":
      return { tone: "default", icon: "pause", key: "idle", since: null };
    case "offline":
      return since
        ? { tone: "warning", icon: "warning", key: "offline", since }
        : { tone: "warning", icon: "warning", key: "offlineNoTime", since: null };
    case "unreachable":
      return since
        ? { tone: "danger", icon: "unreachable", key: "unreachable", since }
        : { tone: "danger", icon: "unreachable", key: "unreachableNoTime", since: null };
  }
}

/** The line under a camera's state: what it is doing, or why not. Keys under `console.venueCameras.line.` */
export type StateLine =
  | { key: "until"; team: string | null; time: string }
  | { key: "next"; team: string | null; time: string }
  | { key: "noPicture" }
  | { key: "recorderOffline" }
  | { key: "nothing" };

export function stateLine(c: VenueCameraView): StateLine {
  if (c.state === "unreachable") return { key: "recorderOffline" };
  if (c.state === "offline") return { key: "noPicture" };
  if (c.now && c.state === "recording")
    return { key: "until", team: c.now.teamName, time: c.now.endsAt };
  if (c.next) return { key: "next", team: c.next.teamName, time: c.next.startsAt };
  return { key: "nothing" };
}

/** The percent of the pitch a camera sees when it sees only part of it; null when it sees all of it or is not marked. */
export function pitchPart(share: number | null): number | null {
  if (share === null || !Number.isFinite(share) || seesWholePitch(share)) return null;
  return pitchSharePercent(share);
}

/** The one other camera still recording a session an offline camera left (name, and the part it sees). */
export interface CoverCamera {
  name: string;
  /** null: it sees the whole pitch, or its pitch is not marked. */
  percent: number | null;
}

/** What the page leads with: an offline recorder first (danger), else the first camera offline in a session. */
export type LeadNotice =
  | { kind: "recorder"; recorder: RecorderView; since: string | null }
  | {
      kind: "camera";
      camera: VenueCameraView;
      since: string | null;
      team: string | null;
      /** The session is now recorded from this one camera only (it watches the same space). */
      cover: CoverCamera | null;
    }
  | null;

export function leadNotice(
  cameras: readonly VenueCameraView[],
  recorders: readonly RecorderView[],
): LeadNotice {
  const used = new Set(cameras.flatMap((c) => (c.recorderId ? [c.recorderId] : [])));
  const down = recorders.find((r) => !r.online && used.has(r.id));
  if (down) return { kind: "recorder", recorder: down, since: down.lastSeenAt };
  const off = cameras.find((c) => c.state === "offline");
  if (!off) return null;
  const session = off.now?.sessionId ?? null;
  const covering = session
    ? cameras.filter(
        (c) =>
          c.id !== off.id &&
          c.spaceId === off.spaceId &&
          c.state === "recording" &&
          c.now?.sessionId === session,
      )
    : [];
  const only = covering.length === 1 ? covering[0] : undefined;
  return {
    kind: "camera",
    camera: off,
    since: off.since,
    team: off.now?.teamName ?? null,
    cover: only ? { name: only.name, percent: pitchPart(only.pitchShare) } : null,
  };
}

const RANK: Record<VenueCameraState, number> = {
  unreachable: 0,
  offline: 1,
  recording: 2,
  connected: 3,
  idle: 4,
};

/** Cameras that need a look first, then by name (the server sends them by name). */
export function cameraOrder(a: VenueCameraView, b: VenueCameraView): number {
  return RANK[a.state] - RANK[b.state] || a.name.localeCompare(b.name);
}

/** "m:ss" left on a code. */
export function clockLeft(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The share of a code's 10 minutes still left, 0 to 100, for its progress bar. */
export function percentLeft(seconds: number, total = 600): number {
  return Math.round((Math.min(Math.max(seconds, 0), total) / total) * 100);
}

/** A code as six boxes and the dash between the groups ("K7M-4Q9" → ["K","7","M","4","Q","9"]). */
export function codeSymbols(code: string): string[] {
  return [...code.replace(/-/g, "")].slice(0, 6);
}
