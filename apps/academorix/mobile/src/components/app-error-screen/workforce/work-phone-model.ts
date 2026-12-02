import type { WorkforceDevice, WorkforceDevicePlatform } from "@academorix/api";

import type { AcademorixMessageKey } from "@/src/types/message.type";

/*
 * The work phone (W5, ACA-1975, ACA-2486): which of the person's phones the server holds, and
 * whether it is THIS phone. Pure: the screen passes the server's list (the caller's own phones,
 * newest first) and the fingerprint of this phone's key (null when it has none), and reads what to
 * show and offer. The fingerprint is the first 16 hex characters of the SHA-256 of the public key
 * as sent, the same the server stores, so "this phone" never needs the key itself.
 */

export type WorkPhoneState =
  | { kind: "none" }
  | { kind: "rejected"; device: WorkforceDevice }
  | { kind: "waiting"; device: WorkforceDevice; here: boolean }
  | { kind: "active"; device: WorkforceDevice; here: boolean };

/**
 * The query for the signed-in person's own phones. A manager (workforce.view / manage) is answered
 * everyone's phones in reach without a staff id, so the screens always send their own.
 */
export const ownPhonesQuery = (staffId: string): { staffId: string } => ({ staffId });

/** Only the person's own phones, should a list ever carry a colleague's. */
export const ownPhones = (
  devices: readonly WorkforceDevice[],
  staffId: string,
): WorkforceDevice[] => devices.filter((d) => d.staffId === staffId);

const newestFirst = (a: WorkforceDevice, b: WorkforceDevice) =>
  a.requestedAt < b.requestedAt ? 1 : a.requestedAt > b.requestedAt ? -1 : 0;

/** The state of the person's work phone, from their own phones and this phone's key fingerprint. */
export function workPhoneState(
  devices: readonly WorkforceDevice[],
  localFingerprint: string | null,
): WorkPhoneState {
  const sorted = [...devices].sort(newestFirst);
  const isHere = (d: WorkforceDevice) =>
    localFingerprint !== null && d.fingerprint.toLowerCase() === localFingerprint.toLowerCase();
  const waiting = sorted.find((d) => d.status === "requested");
  if (waiting) return { kind: "waiting", device: waiting, here: isHere(waiting) };
  const active = sorted.find((d) => d.status === "active");
  if (active) return { kind: "active", device: active, here: isHere(active) };
  const latest = sorted[0];
  if (latest && latest.status === "rejected") return { kind: "rejected", device: latest };
  return { kind: "none" };
}

/** Whether this phone is the person's approved work phone (the one that can prove presence). */
export const isWorkPhoneHere = (s: WorkPhoneState): boolean => s.kind === "active" && s.here;

/**
 * Whether "Set up this phone" is offered: the phone can make the key, and nothing is waiting for a
 * manager (the server keeps one open request per person). An approved phone elsewhere may be
 * replaced: approving this one ends the other.
 */
export function canSetUpHere(s: WorkPhoneState, capable: boolean): boolean {
  if (!capable) return false;
  if (s.kind === "waiting") return false;
  if (s.kind === "active") return !s.here;
  return true;
}

/** Whether "Stop using this phone" is offered: it is this phone, and the server says it may end it. */
export const canStopHere = (s: WorkPhoneState): boolean =>
  s.kind === "active" && s.here && s.device.canRevoke;

/** The 16 hex characters in groups of four, as a manager sees them in the console. */
export function formatFingerprint(fp: string): string {
  return (fp.toLowerCase().match(/.{1,4}/g) ?? []).join(" ");
}

export const LABEL_MAX = 60;

/** Why a phone name can't be sent, or null when it can (1 to 60 characters, no control characters). */
export function phoneLabelProblem(label: string): "empty" | "long" | "invalid" | null {
  const t = label.trim();
  if (t.length === 0) return "empty";
  if (t.length > LABEL_MAX) return "long";
  for (const ch of t) {
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) return "invalid";
  }
  return null;
}

export const PHONE_LABEL_PROBLEM_KEY: Record<"empty" | "long" | "invalid", AcademorixMessageKey> = {
  empty: "mobile.workforce.phone.label.empty",
  long: "mobile.workforce.phone.label.long",
  invalid: "mobile.workforce.phone.label.invalid",
};

/** The name a new phone starts with, by platform; the person may change it. */
export const DEFAULT_LABEL_KEY: Record<WorkforceDevicePlatform, AcademorixMessageKey> = {
  ios: "mobile.workforce.phone.label.defaultIos",
  android: "mobile.workforce.phone.label.defaultAndroid",
};

/** The line under the state's heading. */
export function workPhoneStatusKey(s: WorkPhoneState): AcademorixMessageKey {
  switch (s.kind) {
    case "none":
      return "mobile.workforce.phone.status.none";
    case "rejected":
      return "mobile.workforce.phone.status.rejected";
    case "waiting":
      return s.here
        ? "mobile.workforce.phone.status.waitingHere"
        : "mobile.workforce.phone.status.waitingElsewhere";
    case "active":
      return s.here
        ? "mobile.workforce.phone.status.activeHere"
        : "mobile.workforce.phone.status.activeElsewhere";
  }
}

/** The short word for the Me row and the state chip. */
export function workPhoneWordKey(s: WorkPhoneState): AcademorixMessageKey {
  switch (s.kind) {
    case "none":
      return "mobile.workforce.phone.word.none";
    case "rejected":
      return "mobile.workforce.phone.word.rejected";
    case "waiting":
      return "mobile.workforce.phone.word.waiting";
    case "active":
      return s.here ? "mobile.workforce.phone.word.thisPhone" : "mobile.workforce.phone.word.other";
  }
}
