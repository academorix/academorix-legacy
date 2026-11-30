/*
 * Wallet pass model (C-wallet-pass): plain functions, no React, so a node test can read them.
 *
 * What a pass carries is fixed by the wallet rules: a first name, the drawn character, the
 * programme, the date it is valid until and the academy. NEVER a surname, a photo, a date of birth
 * or medical data. `passFacts` is the one place those five facts are chosen from an athlete: the
 * pass face only ever receives its result, so a surname or a photo cannot reach it by accident.
 *
 * Gaps kept visible here (see the report): the server's `WalletPass` has no valid-until date and no
 * reason for a revoked pass, and the app cannot tell whether a pass is on THIS phone (that needs
 * PassKit `containsPass`, a native module the owner has not decided on).
 */
import type { IssuedWalletPass, WalletPass, WalletPassLocale } from "@academorix/api";

import type { AcademorixMessageKey } from "@/src/types/message.type";
import { PROGRAMMES, programmeOf, type Programme } from "@/src/functions/programme.function";

/** The five facts a pass shows. Nothing else is ever drawn on it. */
export interface PassFacts {
  /** The first name only. */
  firstName: string;
  /** The athlete's public id, only to pick the character's tint (never drawn as text). */
  seed: string;
  /** The character the athlete built (`athlete.avatar`); absent = the default character. */
  avatar?: unknown;
  /** The programme's sport key (tone and the programme word). */
  sportKey: string | null;
  /** The programme this sorts under, or null for an academy-wide pass. */
  programme: Programme | null;
  /** The programme's catalogue key, or null when there is none. */
  programmeKey: AcademorixMessageKey | null;
  /** The academy's name as the session has it. */
  academyName: string;
  /** The last day the pass is valid (ISO date), or null when the server does not say. */
  validUntil: string | null;
}

/**
 * Choose the five facts from an athlete. The input type is wide on purpose (the whole athlete may
 * be passed in); the output has only the five keys, so a test can pin it.
 */
export function passFacts(input: {
  athlete: { id: string; firstName: string; avatar?: unknown };
  sportKey?: string | null;
  academyName: string;
  validUntil?: string | null;
}): PassFacts {
  const sportKey = input.sportKey ?? null;
  const programme = sportKey ? programmeOf(sportKey) : null;
  return {
    firstName: input.athlete.firstName,
    seed: input.athlete.id,
    avatar: input.athlete.avatar,
    sportKey,
    programme,
    programmeKey: programme ? PROGRAMMES[programme].labelKey : null,
    academyName: input.academyName,
    validUntil: input.validUntil ?? null,
  };
}

/** Where a child stands for the caller: no pass, a live pass, or a pass that no longer works. */
export type PassState = "none" | "active" | "revoked";

/**
 * Why a pass is not valid. The server returns `status: "revoked"` and a time, no reason, so the
 * app reads `removed` only when the holder just removed it here; `ended` and `stopped` are drawn
 * for when the server says so (a gap, see the report).
 */
export type PassReason = "removed" | "ended" | "stopped";

/** The newest pass the caller holds for one athlete (the list is newest first, membership only). */
export function latestPassFor(items: readonly WalletPass[], athleteId: string): WalletPass | null {
  return items.find((p) => p.kind === "membership" && p.subjectId === athleteId) ?? null;
}

export function passStateOf(pass: WalletPass | null): PassState {
  if (!pass) return "none";
  return pass.status === "active" ? "active" : "revoked";
}

/** How an issued pass reaches the person. */
export type PassHandOff = "apple" | "google" | "in-app";

/**
 * The wallet that belongs to the platform: Apple Wallet on iOS (when the server made the signed
 * file), Google Wallet on Android (when the academy has the link), else the code in the app. A
 * Google link is never offered on iOS. The signed Apple file (`applePkpassBase64`) is still never
 * handed to the system from this app: there is no PassKit module (verdict M15; owed: the owner's
 * native PassKit decision, gaps row 9) and the share sheet could send a live code and a child's
 * name through any app. So on iOS the flow shows the in-app code for an "apple" answer until that
 * module exists; the answer is kept so the hand-off is right the day it does. The server sets a
 * field to null when that wallet is not set up for the academy.
 */
export function handOffFor(
  issued: Pick<IssuedWalletPass, "applePkpassBase64" | "googleSaveUrl">,
  os: string,
): PassHandOff {
  if (os === "ios" && issued.applePkpassBase64) return "apple";
  if (os === "android" && issued.googleSaveUrl) return "google";
  return "in-app";
}

/** The pass-face language from the app's catalogue (`en`, `ar` or `ru`; anything else reads English). */
export function passLocale(catalog: string): WalletPassLocale {
  return catalog === "ar" ? "ar" : catalog === "ru" ? "ru" : "en";
}

/** The label key of the add button for a platform. */
export function addLabelKey(os: string): AcademorixMessageKey {
  // iOS gets the generic line too: the pass is not an Apple Wallet file (M15), so the button never
  // says "Apple Wallet" (M13).
  if (os === "android") return "mobile.walletPass.add.google";
  return "mobile.walletPass.add.generic";
}

/** The pass-face state key for a reason (or the live pass). */
export const FACE_STATE_KEY: Record<
  PassReason | "active" | "invalid" | "preview",
  AcademorixMessageKey
> = {
  preview: "mobile.walletPass.face.statePreview",
  active: "mobile.walletPass.face.stateActive",
  invalid: "mobile.walletPass.face.stateInvalid",
  removed: "mobile.walletPass.face.stateRemoved",
  ended: "mobile.walletPass.face.stateEnded",
  stopped: "mobile.walletPass.face.stateStopped",
};

/** The explanation under a pass that no longer works, per reason; `unknown` = the plain sentence. */
export const INVALID_BODY_KEY: Record<PassReason | "unknown", AcademorixMessageKey> = {
  unknown: "mobile.walletPass.invalid.body",
  removed: "mobile.walletPass.invalid.removed",
  ended: "mobile.walletPass.invalid.ended",
  stopped: "mobile.walletPass.invalid.stopped",
};

/**
 * The date a pass shows as "Valid until": the membership's period end, but only for a membership
 * that is active or trialing and whose period has not ended. A cancelled, paused or past-due one
 * shows no date (the pass would claim a validity the membership no longer has); never invented.
 */
export function validUntilOf(
  membership: { status: string; currentPeriodEnd: string } | null | undefined,
  today: string,
): string | null {
  if (!membership) return null;
  if (membership.status !== "active" && membership.status !== "trialing") return null;
  return membership.currentPeriodEnd >= today ? membership.currentPeriodEnd : null;
}
