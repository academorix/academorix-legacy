/*
 * Carve flags and what happens when one goes off again (ACA-3095, ACA-3159, ACA-3161; CTO rulings
 * 2 Dec, FIG-88). A carve flag (`carve.<name>.enabled`) moves a part of one service into its own
 * service. Turned off after it was on, the old service would serve the rows it still holds, which
 * are stale. So every carve flag is in exactly one of two lists:
 *
 *   CARVE_FLAGS_WITH_ROLLBACK   the carve handles the flag going off by itself (ACA-3095): the new
 *                               service's rows are copied back before the old path serves them, or
 *                               the old path fails closed (access control).
 *   CARVE_FLAGS_FAIL_CLOSED     no copy-back yet. The flag can't be turned on in any environment:
 *                               config refuses the write (global, academy or user layer), and a
 *                               default or stored override that says on reads OFF, with a warning
 *                               that names the key only. A flag that was ever on refuses an OFF
 *                               write (or a removed override) instead of quietly serving stale rows.
 *
 * One registry for every service, keyed by string: a carve that has not landed yet is covered the
 * moment its flag is declared. A carve moves from the second list to the first in the commit that
 * lands its copy-back. `unclassifiedCarveFlags` (tested against the catalogue) fails when a declared
 * carve flag is in neither list, so a new carve can't slip through. Pure: config enforces it
 * (services/platform/config/src/modules/flags).
 */

/** A carve flag key: `carve.<name>.enabled`. */
export const CARVE_FLAG_PATTERN = /^carve\.[a-z0-9_]+\.enabled$/;

/** Whether a flag key is a carve flag. */
export const isCarveFlagKey = (key: string): boolean => CARVE_FLAG_PATTERN.test(key);

/**
 * Carves whose flag may go off after it was on (ACA-3095): the item that rolls each one back.
 * Declared on their own carve branches until they land.
 */
export const CARVE_FLAGS_WITH_ROLLBACK = {
  "carve.identity_oversight.enabled":
    "ACA-2798: officials and device keys copy back from oversight and fail closed (ACA-3095)",
  "carve.staff_credentials.enabled":
    "ACA-2801: staff credentials copy back from the credentials service (ACA-3095)",
  "carve.scheduling_resources.enabled": "ACA-2802: resources copy back from facilities (ACA-3095)",
  "carve.attendance_credentials.enabled":
    "ACA-2805: gate check-in fails closed once an academy was served from front-desk (ACA-3095)",
} as const satisfies Readonly<Record<string, string>>;

/**
 * Carves with no copy-back yet (ACA-3161, ACA-3159): the flag stays off everywhere. Each entry
 * names the carve and the item that lifts its guard by building the copy-back.
 */
export const CARVE_FLAGS_FAIL_CLOSED = {
  "carve.payroll.enabled":
    "ACA-2800 (HIGH: money and PII): pay profiles and pay runs in services/workforce/payroll",
  "carve.skill_challenges.enabled":
    "ACA-2807: skills challenges in their own service (declared on the 2807 carve branch)",
  "carve.development_match_stats.enabled":
    "ACA-2806: match stats in development (declared on the 2806 carve branch)",
  "carve.video_allowance.enabled":
    "ACA-2796: Video Analytics packs in services/vision/video-allowance",
  "carve.ai_video_usage.enabled":
    "ACA-2797: Video Analytics usage ledger in services/vision/video-allowance",
  "carve.approvals.enabled":
    "ACA-2804 (HIGH: money): approvals in services/desk/approvals; copy-back is ACA-3159 (declared on the 2804 carve branch)",
  "carve.tenancy_realms.enabled":
    "ACA-2799 (HIGH: access control, CTO ruling 2 Dec, FIG-88): realms (sign-in authorities) in services/oversight/oversight; no copy-back, so it fails closed (declared on the 2799 carve branch)",
} as const satisfies Readonly<Record<string, string>>;

/** A carve flag key that fails closed (no copy-back yet). */
export type FailClosedCarveFlag = keyof typeof CARVE_FLAGS_FAIL_CLOSED;

/** A carve flag key whose carve rolls back by itself. */
export type RollbackCarveFlag = keyof typeof CARVE_FLAGS_WITH_ROLLBACK;

/** The fail-closed carve flag keys, in registry order. */
export const FAIL_CLOSED_CARVE_FLAGS = Object.keys(
  CARVE_FLAGS_FAIL_CLOSED,
) as readonly FailClosedCarveFlag[];

/** Whether a key is a carve flag with no copy-back (it can't be turned on). */
export const isFailClosedCarve = (key: string): key is FailClosedCarveFlag =>
  Object.hasOwn(CARVE_FLAGS_FAIL_CLOSED, key);

/**
 * The declared carve flags that are in neither list, in the order given. Empty means every carve
 * is classified; anything else is a carve that could serve stale rows when its flag goes off.
 */
export function unclassifiedCarveFlags(keys: readonly string[]): string[] {
  return keys.filter(
    (k) =>
      isCarveFlagKey(k) &&
      !Object.hasOwn(CARVE_FLAGS_WITH_ROLLBACK, k) &&
      !Object.hasOwn(CARVE_FLAGS_FAIL_CLOSED, k),
  );
}

/** Why a flag write is refused by the carve rule. */
export type CarveWriteRefusal = "carve_on_without_copy_back" | "carve_off_after_on";

/**
 * Why an override write to `key` is refused by the carve rule, or null when it may be stored, at
 * any layer. `value` is the value written (`null` removes the override); `everOn` is whether the
 * flag was ever stored on (its history or the stored global value). A fail-closed carve refuses
 * `true` always, and refuses `false` or a removal once it was on: going off would serve the old
 * service's stale rows, so it stays as it is until its copy-back lands.
 */
export function carveWriteRefusal(
  key: string,
  value: unknown,
  everOn: boolean,
): CarveWriteRefusal | null {
  if (!isFailClosedCarve(key)) return null;
  if (value === true) return "carve_on_without_copy_back";
  if (everOn && (value === false || value === null)) return "carve_off_after_on";
  return null;
}

/** The words of each refusal (the Ops app shows its own copy for the code). */
export const CARVE_WRITE_REFUSAL_TEXT: Readonly<Record<CarveWriteRefusal, string>> = {
  carve_on_without_copy_back:
    "This carve has no copy-back yet, so its flag stays off in every environment until the copy-back lands",
  carve_off_after_on:
    "This carve flag was on before; switching it off would serve the old service's stale rows, so it stays as it is until its copy-back lands",
};

/**
 * Effective flag values with every fail-closed carve read OFF (pure). `forced` lists the keys a
 * default or override had turned on, for a warning that names the key and nothing else.
 */
export function withFailClosedCarvesOff<T extends Readonly<Record<string, unknown>>>(
  values: T,
): { values: T; forced: FailClosedCarveFlag[] } {
  const forced = FAIL_CLOSED_CARVE_FLAGS.filter((k) => values[k] === true);
  if (forced.length === 0) return { values, forced };
  const out: Record<string, unknown> = { ...values };
  for (const k of forced) out[k] = false;
  return { values: out as T, forced };
}
