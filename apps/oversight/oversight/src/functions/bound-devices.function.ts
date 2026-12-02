import type { BoundDevice, BoundDevices, RebindRequest } from "@academorix/oversight-api";

/*
 * The devices bound to an account, as pure rules (no React: the node test runs this file as it is). A bound device
 * is a NAME and a KEY ID: no face, no fingerprint and no key is ever in the app or on the wire (PRESENCE-AND-PROOF.md
 * section 1). Which of the listed devices is THIS browser is the one thing the server cannot say: the browser keeps
 * the id of the device it bound, per official, in its own storage (an id, nothing secret), so a stamp with no
 * connection still knows which device it is made on.
 */

const STORAGE_PREFIX = "presence-device:";

/** The key the id of this browser's device is kept under, per official. */
export const deviceStorageKey = (ownerId: string): string => `${STORAGE_PREFIX}${ownerId}`;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const storageOf = (): StorageLike | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** The device id this browser bound for the official, or `null` (storage may be blocked: that is "none", never an error). */
export function rememberedDevice(
  ownerId: string,
  storage: StorageLike | null = storageOf(),
): string | null {
  try {
    return storage?.getItem(deviceStorageKey(ownerId)) || null;
  } catch {
    return null;
  }
}

export function rememberDevice(
  ownerId: string,
  deviceId: string,
  storage: StorageLike | null = storageOf(),
): void {
  try {
    storage?.setItem(deviceStorageKey(ownerId), deviceId);
  } catch {
    // A browser that keeps nothing binds again next time.
  }
}

export function forgetDevice(ownerId: string, storage: StorageLike | null = storageOf()): void {
  try {
    storage?.removeItem(deviceStorageKey(ownerId));
  } catch {
    // Nothing to forget.
  }
}

/**
 * Which of the caller's own devices is this browser: the remembered one while it is still active; with none
 * remembered, the sample inspector's browser device when `adoptSample` is set (the sample world binds one to each
 * sample inspector on their first day; a real browser has none until it is bound). A device waiting for a rebind
 * or ended is not usable for a stamp.
 */
export function thisDeviceOf(
  mine: readonly BoundDevice[],
  remembered: string | null,
  adoptSample: boolean,
): BoundDevice | null {
  const usable = mine.filter((d) => d.state === "active");
  const known = remembered ? usable.find((d) => d.id === remembered) : undefined;
  if (known) return known;
  if (remembered) return null;
  return adoptSample ? (usable.find((d) => d.kind === "web") ?? null) : null;
}

/** The devices that belong to the caller, from a list that may hold others' (an authority view). */
export const ownDevices = (list: BoundDevices, officialId: string): BoundDevice[] =>
  list.devices.filter((d) => d.owner.id === officialId);

/** A device can ask to be bound again only while it works, and not while a request waits. */
export function canRequestRebind(device: BoundDevice, rebinds: readonly RebindRequest[]): boolean {
  return (
    device.state === "active" &&
    !rebinds.some((r) => r.device.id === device.id && r.state === "waiting")
  );
}

/** The rebinds this official may decide: waiting, and never their own. */
export function rebindsToDecide(
  list: Pick<BoundDevices, "rebinds" | "canApprove">,
  officialId: string,
): RebindRequest[] {
  if (!list.canApprove) return [];
  return list.rebinds.filter((r) => r.state === "waiting" && r.official.id !== officialId);
}

export const REBIND_REASONS = ["new_phone", "biometrics_changed", "lost", "other"] as const;

/** A device's name as typed: one to sixty characters, naming no person is the server's to refuse. */
export function deviceNameProblem(name: string): "empty" | "long" | null {
  const t = name.trim();
  if (t === "") return "empty";
  return t.length > 60 ? "long" : null;
}

export const DEVICE_NAME_MAX = 60;
