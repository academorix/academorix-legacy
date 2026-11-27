import { createHash } from "node:crypto";

/*
 * workforce's phone-binding rules (W5): pure, no I/O, no Encore. `api-devices.ts` reads and writes; these decide what a request
 * may carry and who may decide it. The server holds only the PUBLIC half of a phone's key and a short fingerprint of it; the phone
 * keeps the private half in its secure chip. Exported signatures (keep this block current):
 *
 *   DEVICE_PLATFORMS                 "ios" | "android"
 *   DEVICE_STATUSES                  requested, active, rejected, revoked, replaced
 *   LABEL_MAX                        60 characters
 *   KEY_MIN / KEY_MAX                the public key's length in characters (base64url, no padding)
 *   cleanDeviceLabel(v)              { ok: true; label } | { ok: false }          1 to 60 characters once trimmed, no control characters
 *   cleanPublicKey(v)                { ok: true; key } | { ok: false }            base64url only, KEY_MIN to KEY_MAX
 *   fingerprintOf(key): string       the first 16 hex characters of the key's SHA-256 (what a manager is shown)
 *   mayDecide(input): boolean        a manager decides a request; never one's own unless the only manager (`soleManager`)
 *   mayRevoke(input): boolean        a manager ends any active phone; a person only their own
 */

export type DevicePlatform = "ios" | "android";
export const DEVICE_PLATFORMS = ["ios", "android"] as const satisfies readonly DevicePlatform[];

export type DeviceStatus = "requested" | "active" | "rejected" | "revoked" | "replaced";
export const DEVICE_STATUSES = [
  "requested",
  "active",
  "rejected",
  "revoked",
  "replaced",
] as const satisfies readonly DeviceStatus[];

export const LABEL_MAX = 60;
export const KEY_MIN = 40;
export const KEY_MAX = 2048;

export function cleanDeviceLabel(v: unknown): { ok: true; label: string } | { ok: false } {
  if (typeof v !== "string") return { ok: false };
  const t = v.trim();
  // eslint-disable-next-line no-control-regex
  if (t.length < 1 || t.length > LABEL_MAX || /[\u0000-\u001f\u007f]/.test(t)) return { ok: false };
  return { ok: true, label: t };
}

export function cleanPublicKey(v: unknown): { ok: true; key: string } | { ok: false } {
  if (typeof v !== "string") return { ok: false };
  const t = v.trim();
  if (t.length < KEY_MIN || t.length > KEY_MAX || !/^[A-Za-z0-9_-]+$/.test(t)) return { ok: false };
  return { ok: true, key: t };
}

export function fingerprintOf(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex").slice(0, 16);
}

export function mayDecide(input: {
  managerId: string;
  requesterId: string;
  soleManager: boolean;
}): boolean {
  return input.managerId !== input.requesterId || input.soleManager;
}

export function mayRevoke(input: {
  callerId: string;
  ownerId: string;
  isManager: boolean;
}): boolean {
  return input.isManager || input.callerId === input.ownerId;
}
