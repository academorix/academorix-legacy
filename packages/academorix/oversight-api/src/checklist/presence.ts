import type { LngLat } from "../contracts/common";
import type {
  AssuranceLevel,
  DeviceKind,
  StampFlag,
  StampMethod,
  StampPlaceState,
  StampSignals,
} from "../contracts/presence";

/*
 * The proof of presence as pure rules (PRESENCE-AND-PROOF.md): how far a position is from a branch's
 * outline, and what a stamp says from the position, the method, what the phone reported and the
 * authority's lock. The phone checks against the outline in its downloaded pack and the server decides
 * again with these same functions; no clock and no random: the caller passes the times.
 */

const EARTH_M = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;

/** Metres between two positions (haversine). */
export function distanceBetweenM(a: LngLat, b: LngLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A position in metres east and north of `origin` (flat earth: right for a few kilometres). */
function flat(p: LngLat, origin: LngLat): [number, number] {
  return [
    rad(p[0] - origin[0]) * Math.cos(rad(origin[1])) * EARTH_M,
    rad(p[1] - origin[1]) * EARTH_M,
  ];
}

/** Whether a position is inside a ring of positions (ray casting). */
export function insideRing(at: LngLat, ring: readonly LngLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > at[1] !== yj > at[1] && at[0] < ((xj - xi) * (at[1] - yi)) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
}

/** Metres from a position to a ring's outline: 0 inside it, else the distance to its nearest edge. */
export function distanceToOutlineM(at: LngLat, ring: readonly LngLat[]): number {
  if (ring.length < 3) return ring[0] ? distanceBetweenM(at, ring[0]) : Number.POSITIVE_INFINITY;
  if (insideRing(at, ring)) return 0;
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < ring.length; i += 1) {
    const [ax, ay] = flat(ring[i]!, at);
    const [bx, by] = flat(ring[(i + 1) % ring.length]!, at);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/** The accuracy above which a position is flagged as weak (metres). */
export const WEAK_ACCURACY_M = 100;
/** Seconds the device clock may differ from the server's before the stamp is flagged. */
export const CLOCK_TOLERANCE_SECONDS = 120;

export interface StampJudgement {
  place: StampPlaceState;
  distanceM: number | null;
  accuracyM: number | null;
  flags: readonly StampFlag[];
  assurance: AssuranceLevel;
  startAllowed: boolean;
}

export interface JudgeStampInput {
  method: StampMethod;
  position?: { at: LngLat; accuracyM: number };
  declined: boolean;
  outline: readonly LngLat[];
  marginM: number;
  /** The licence code on the academy's display (or the entrance photo, or a supervisor's code) was accepted. */
  proven: boolean;
  signals?: StampSignals;
  deviceKind: DeviceKind;
  /** The device's time of the event and the server's time when it arrived, in milliseconds. */
  deviceTimeMs: number;
  serverTimeMs: number;
  lock: "on" | "off";
}

/**
 * What a stamp says. A position inside the outline plus the margin is `at_place`; a proven code, an
 * entrance photo or a supervisor's code is `by_code`; a position outside is `off_site`; no position is
 * `declined`. A failed check, a simulated location, a passcode, a gallery picture, an offline signature
 * or a clock that is off flags the event for review and never blocks it. The start is allowed at the
 * place or by a code, or whatever the place when the lock is off.
 */
export function judgeStamp(input: JudgeStampInput): StampJudgement {
  const { signals = {} } = input;
  const flags: StampFlag[] = [];
  const distanceM = input.position ? distanceToOutlineM(input.position.at, input.outline) : null;
  const accuracyM = input.position ? input.position.accuracyM : null;

  let place: StampPlaceState;
  if (input.method !== "position") {
    place = input.proven ? "by_code" : input.declined ? "declined" : "off_site";
  } else if (input.position) {
    place = distanceM! <= input.marginM ? "at_place" : "off_site";
  } else {
    place = "declined";
  }
  if (place === "off_site") flags.push("off_site");
  if (place === "declined") flags.push("place_declined");
  if (accuracyM !== null && accuracyM > WEAK_ACCURACY_M) flags.push("weak_accuracy");
  if (signals.mockLocation) flags.push("mock_location");
  if (signals.attestation === "failed") flags.push("attestation_failed");
  if (signals.passcodeFallback) flags.push("passcode_fallback");
  if (signals.fromGallery) flags.push("gallery_picture");
  if (signals.offline) flags.push("offline");
  if (signals.biometricsChanged) flags.push("biometrics_changed");
  const skew = Math.abs(input.serverTimeMs - input.deviceTimeMs) / 1000;
  if (
    !signals.offline &&
    (skew > CLOCK_TOLERANCE_SECONDS ||
      Math.abs(signals.clockOffsetSeconds ?? 0) > CLOCK_TOLERANCE_SECONDS)
  )
    flags.push("clock_off");
  if (input.deviceKind === "web") flags.push("web_assurance");

  const assurance: AssuranceLevel =
    input.deviceKind === "web"
      ? "web_passkey"
      : signals.passcodeFallback
        ? "passcode"
        : "native_attested";
  const startAllowed = input.lock === "off" || place === "at_place" || place === "by_code";
  return { place, distanceM, accuracyM, flags, assurance, startAllowed };
}

/** The assertion the demo's simulated passkey signs a challenge with: the device it is, and the challenge (a real device signs with its key). */
export const demoAssertionOf = (challenge: string, deviceId: string): string =>
  `demo-assertion:${deviceId}:${challenge}`;
