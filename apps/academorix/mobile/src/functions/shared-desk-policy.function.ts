/*
 * Shared-desk mode (row 4.40, owner decision OD-7): pure policy over the academy's
 * `frontDesk.sharedDesk.*` settings. A device is a shared desk only when the academy's
 * registered device list has it with `sharedDesk: true`; every other value is the academy's
 * (the defaults are the decision). No React or native import here, so it is unit-tested.
 */

export type DeskAction = "checkIn" | "pickupRelease" | "payments" | "visitors" | "incidents";

export interface DeskDevice {
  id: string;
  name: string;
  sharedDesk: boolean;
}

export interface SharedDeskPolicy {
  /** This device is registered and switched on as a shared desk. */
  active: boolean;
  /** Lock after this long without a touch. */
  relockMs: number;
  /** `false` = Face ID / fingerprint only. */
  allowPasscode: boolean;
  /** Cover every screen in the app switcher (the idle lock always covers). */
  privacyCover: boolean;
  /** Local "HH:MM" to sign out at, or null. */
  shiftEnd: string | null;
  actions: readonly string[];
  guidedAccess: boolean;
}

const MINUTE = 60_000;

export const NOT_A_DESK: SharedDeskPolicy = {
  active: false,
  relockMs: 2 * MINUTE,
  allowPasscode: true,
  privacyCover: false,
  shiftEnd: null,
  actions: [],
  guidedAccess: false,
};

/** The valid entries of the registered device list (anything malformed is ignored). */
export function deskDevices(value: unknown): DeskDevice[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (d): d is DeskDevice =>
      typeof d === "object" &&
      d !== null &&
      typeof (d as DeskDevice).id === "string" &&
      typeof (d as DeskDevice).name === "string" &&
      typeof (d as DeskDevice).sharedDesk === "boolean",
  );
}

/** The policy for `deviceId` from an Effective Set's entries. */
export function sharedDeskPolicy(
  entries: readonly { key: string; value: unknown }[] | undefined,
  deviceId: string | null,
): SharedDeskPolicy {
  if (!entries || !deviceId) return NOT_A_DESK;
  const get = (k: string) => entries.find((e) => e.key === `frontDesk.sharedDesk.${k}`)?.value;
  const me = deskDevices(get("devices")).find((d) => d.id === deviceId);
  if (!me?.sharedDesk) return NOT_A_DESK;
  const minutes = get("idleRelockMinutes");
  const shiftEnd = get("shiftEndSignOut");
  const actions = get("allowedActions");
  return {
    active: true,
    relockMs: (typeof minutes === "number" && minutes > 0 ? minutes : 2) * MINUTE,
    allowPasscode: get("unlock") !== "biometricOnly",
    privacyCover: get("privacyCover") !== false,
    shiftEnd: typeof shiftEnd === "string" && /^\d\d:\d\d$/.test(shiftEnd) ? shiftEnd : null,
    actions: Array.isArray(actions) ? actions.filter((a) => typeof a === "string") : [],
    guidedAccess: get("guidedAccess") === true,
  };
}

/** Off a shared desk every action follows the member's own permissions. */
export function deskActionAllowed(policy: SharedDeskPolicy, action: DeskAction): boolean {
  return !policy.active || policy.actions.includes(action);
}

/** The list with this device registered and its toggle set (added when missing). */
export function withDeskDevice(
  list: readonly DeskDevice[],
  device: { id: string; name: string },
  on: boolean,
): DeskDevice[] {
  const name = device.name.slice(0, 80);
  return list.some((d) => d.id === device.id)
    ? list.map((d) => (d.id === device.id ? { ...d, sharedDesk: on } : d))
    : [...list, { id: device.id, name, sharedDesk: on }];
}

/** Whether the local wall-clock time `hhmm` fell inside (from, to] (epoch ms). */
export function shiftEndBetween(hhmm: string, from: number, to: number): boolean {
  const [h, m] = hhmm.split(":").map(Number);
  const at = new Date(to);
  at.setHours(h!, m!, 0, 0);
  if (at.getTime() > to) at.setDate(at.getDate() - 1);
  return at.getTime() > from;
}
