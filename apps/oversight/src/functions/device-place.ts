import type { DevicePlace } from "@academorix/oversight-api";

/*
 * Reading where the phone is, at an event and never between events (PRESENCE-AND-PROOF.md section 2:
 * "location is read only at the moment of the event; there is no tracking"). The app asks once, when the
 * person presses Check my place, Start, or takes a picture of evidence, and keeps the answer only as long as
 * the screen that asked needs it (never stored, never a trail: there is no `watchPosition` in this app).
 * A phone that gives no place says why, and the stamp then carries that reason and is flagged, never lost.
 *
 * The pure parts (a position to the contract's place, the reason a refusal stands for) are tested; the
 * browser's own call is `readPlaceOnce`, which touches `navigator` only when it is called.
 */

export type PlaceDeclinedReason = "no_signal" | "indoors" | "permission_refused" | "other";

export type PlaceReading =
  | { kind: "place"; place: DevicePlace }
  | { kind: "declined"; reason: PlaceDeclinedReason };

/** The part of a browser position this file reads. */
export interface PositionLike {
  coords: { latitude: number; longitude: number; accuracy: number };
}

/** A position as the contract writes it: longitude first, the accuracy in whole metres (never below one). */
export function placeOfPosition(position: PositionLike): DevicePlace {
  const { latitude, longitude, accuracy } = position.coords;
  return {
    at: [longitude, latitude],
    accuracyM: Math.max(1, Math.round(Number.isFinite(accuracy) ? accuracy : 1)),
  };
}

/** Whether a number is a position on the earth (a phone that answers nonsense is read as giving no place). */
export function isUsablePosition(position: PositionLike): boolean {
  const { latitude, longitude, accuracy } = position.coords;
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    Number.isFinite(accuracy) &&
    accuracy >= 0
  );
}

/** What a refusal of the browser's position call stands for (`GeolocationPositionError.code`: 1 denied, 2 unavailable, 3 timed out). */
export function declinedReasonOf(code: number | undefined): PlaceDeclinedReason {
  switch (code) {
    case 1:
      return "permission_refused";
    case 2:
    case 3:
      return "no_signal";
    default:
      return "other";
  }
}

/** How long the phone is given to answer before the app says there is no signal (milliseconds). */
export const PLACE_TIMEOUT_MS = 12_000;

/**
 * Asks the browser for the position once. No answer, a refusal and a position that is not one all come back as
 * a reading that says why; nothing here throws. The position is never watched and never kept.
 */
export function readPlaceOnce(): Promise<PlaceReading> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      resolve({ kind: "declined", reason: "other" });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve(
          isUsablePosition(position)
            ? { kind: "place", place: placeOfPosition(position) }
            : { kind: "declined", reason: "no_signal" },
        ),
      (error) => resolve({ kind: "declined", reason: declinedReasonOf(error?.code) }),
      // A fresh reading: an old one would say where the phone was, not where it is.
      { enableHighAccuracy: true, timeout: PLACE_TIMEOUT_MS, maximumAge: 0 },
    );
  });
}

/** How long a call for help waits for the position before it goes without one (milliseconds). */
export const HELP_PLACE_WAIT_MS = 2000;

/**
 * The reading if it arrives within `ms`, else `null`: a call for help never waits for a slow position (the full
 * reading may take `PLACE_TIMEOUT_MS`). The slow reading is simply dropped.
 */
export async function readPlaceWithin(
  ms: number,
  read: () => Promise<PlaceReading> = readPlaceOnce,
): Promise<PlaceReading | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([read(), slow]);
  } finally {
    clearTimeout(timer);
  }
}

/** The address a map app opens for "Navigate": the place's position as the contract writes it (longitude first). */
export function navigateUrl(to: readonly [number, number]): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${to[1]},${to[0]}`;
}
