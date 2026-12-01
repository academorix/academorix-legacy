import type { BiometricKind, BiometricResult } from "@academorix/identity";

/*
 * The biometric lock (ACA-1325, M0; board OversightSignInStates, frames 5 and 6), as pure state so
 * it is tested in node. The screen and the phone's prompt are `components/session-lock.tsx`.
 *
 * - A session the app finds when it opens is locked at once: the phone may have been picked up by
 *   someone else. A sign-in made in this run of the app is not (the person just proved who they are).
 * - After a short time away (`LOCK_AFTER_MS` in the background) the app locks again. A clock that
 *   went backwards locks too.
 * - Nothing is shown while it is locked, nor while the app is in the background (the app switcher's
 *   picture), nor before the phone has said what it can unlock with.
 * - A phone with no passcode and no biometrics cannot be unlocked, so the lock does not apply there.
 * - The session is the server's: the lock never ends or extends it, and keeps no token of its own.
 */

/** How long the app may be away before it locks again ("a short time away"). */
export const LOCK_AFTER_MS = 60_000;

/** Biometric tries the screen counts before it says the passcode will be asked. */
export const BIOMETRIC_TRIES = 3;

/** Why an unlock did not work, as the gate answers it. */
export type UnlockFailure = Extract<BiometricResult, { ok: false }>["reason"];

/** The lock's state. */
export interface LockState {
  /** Whether the lock has seen a signed-in session. */
  signedIn: boolean;
  phase: "open" | "locked";
  /** When the app last left the foreground, while it is away. */
  hiddenAt: number | null;
  /** Biometric tries that did not recognise the person since the lock closed. */
  failures: number;
  /** The last unlock's failure, for the screen's words. */
  lastFailure: UnlockFailure | null;
}

/** What changes the lock. */
export type LockEvent =
  /** The session read answered; `firstRead` is the first answer since the app opened. */
  | { type: "session"; signedIn: boolean; firstRead: boolean }
  /** The app left the foreground at `at` (ms). */
  | { type: "hidden"; at: number }
  /** The app came back at `at` (ms). */
  | { type: "visible"; at: number }
  /** The phone's prompt answered. */
  | { type: "result"; result: BiometricResult };

/** Nobody signed in, nothing locked. */
export const INITIAL_LOCK: LockState = {
  signedIn: false,
  phase: "open",
  hiddenAt: null,
  failures: 0,
  lastFailure: null,
};

function locked(state: LockState): LockState {
  return { ...state, phase: "locked", hiddenAt: null, failures: 0, lastFailure: null };
}

/**
 * The lock's reducer.
 *
 * @param state - The state before the event.
 * @param event - What happened.
 * @returns The state after it.
 */
export function lockReducer(state: LockState, event: LockEvent): LockState {
  switch (event.type) {
    case "session": {
      if (!event.signedIn) return INITIAL_LOCK;
      if (state.signedIn) return state;
      const next = { ...INITIAL_LOCK, signedIn: true };
      return event.firstRead ? locked(next) : next;
    }
    case "hidden":
      return state.hiddenAt === null ? { ...state, hiddenAt: event.at } : state;
    case "visible": {
      if (state.hiddenAt === null) return state;
      const away = event.at - state.hiddenAt;
      if (state.signedIn && state.phase === "open" && (away >= LOCK_AFTER_MS || away < 0))
        return locked(state);
      return { ...state, hiddenAt: null };
    }
    case "result": {
      if (state.phase !== "locked") return state;
      if (event.result.ok) return { ...state, phase: "open", failures: 0, lastFailure: null };
      const reason = event.result.reason;
      const failures =
        reason === "failed"
          ? state.failures + 1
          : reason === "lockout"
            ? BIOMETRIC_TRIES
            : state.failures;
      return { ...state, failures, lastFailure: reason };
    }
  }
}

/**
 * Biometric tries left before the passcode is asked.
 *
 * @param state - The lock's state.
 * @returns A number from `BIOMETRIC_TRIES` down to 0.
 */
export function triesLeft(state: LockState): number {
  return Math.max(0, BIOMETRIC_TRIES - state.failures);
}

/**
 * Whether the lock applies on this phone: the flag is on and the phone has something to unlock
 * with (a passcode at least).
 *
 * @param flagOn - `oversight-mobile.biometricUnlock`.
 * @param kind - What the phone offers, `null` while it has not answered.
 * @returns `true` when the lock is in force.
 */
export function lockApplies(flagOn: boolean, kind: BiometricKind | null): boolean {
  return flagOn && kind !== null && kind !== "none";
}

/**
 * Whether the app's screens are covered.
 *
 * @param input - The flag, whether a session is signed in now, what the phone offers, the lock's
 *   state and whether the app is in the foreground.
 * @returns `true` when nothing of the app may show.
 */
export function isCovered(input: {
  flagOn: boolean;
  signedIn: boolean;
  kind: BiometricKind | null;
  lock: LockState;
  active: boolean;
}): boolean {
  const { flagOn, signedIn, kind, lock, active } = input;
  if (!flagOn || !signedIn) return false;
  // The phone has not said yet what it can unlock with: show nothing until it has.
  if (kind === null) return true;
  if (kind === "none") return false;
  // The lock has not seen this session yet (the render before its first answer).
  if (!lock.signedIn) return true;
  return lock.phase === "locked" || !active;
}

/** How the screen names the way to unlock: the phone's own word for it. */
export type UnlockMethod = "faceId" | "touchId" | "face" | "fingerprint" | "passcode" | "other";

/**
 * The phone's name for what it unlocks with: Face ID and Touch ID on an iPhone, the face or the
 * fingerprint on Android, the passcode when that is all there is.
 *
 * @param kind - What the phone offers.
 * @param os - `Platform.OS`.
 * @returns The method whose words the screen shows.
 */
export function unlockMethod(kind: BiometricKind, os: string): UnlockMethod {
  const ios = os === "ios";
  switch (kind) {
    case "face":
      return ios ? "faceId" : "face";
    case "fingerprint":
      return ios ? "touchId" : "fingerprint";
    case "iris":
      return "other";
    case "device_credential":
    case "none":
      return "passcode";
  }
}
