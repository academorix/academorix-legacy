import { ADD_ONS, type AddOnId } from "@academorix/domain";

/*
 * Status chips, the pure part. The domain has no module catalogue that says "built / not built"
 * (module flags are pilot switches, not build state). What the code does say is each add-on's
 * `launchState` (pricing-catalogue.ts): only `live` is sold today; `soon` / `after_launch` are not
 * built. A chip that stands for such an add-on may never be set to Live or Beta; keys with no
 * code evidence have no ceiling (the operator decides).
 *
 * Owner decision 2026-11-16: every add-on is Live (ACA-1542). CTO decision 28 Nov: the Ads
 * connector is off sale until it connects something (`launchState: "soon"`), so its two chips (the
 * marketing topic and its add-on page) are capped at Coming; migration 12 brought the stored ones down.
 */

export type ChipStatus = "live" | "beta_invite" | "coming";
export const STATUSES: readonly ChipStatus[] = ["live", "beta_invite", "coming"];

/** Topic chips that stand for a priced add-on (a page about several things, like /white-label, is not one). */
export const ADD_ON_CHIPS: Readonly<Record<string, AddOnId>> = {
  "/white-label#white-label": "white_label",
  "/white-label#own-email-sender": "email_sender",
  "/product/setup#guided-onboarding": "guided_onboarding",
  "/product/marketing#ads": "ads_connector",
  "/pricing/add-ons/ads-connector": "ads_connector",
  "/pricing/add-ons/own-domain": "own_domain",
  "/pricing/add-ons/payroll-wps": "payroll",
};

/** `coming` when the code marks the thing not built; null when the code has no opinion. */
export function codeCeiling(
  key: string,
  addOns: Readonly<Record<AddOnId, { launchState: string }>> = ADD_ONS,
): "coming" | null {
  const id = ADD_ON_CHIPS[key];
  if (!id) return null;
  const s = addOns[id].launchState;
  return s === "soon" || s === "after_launch" ? "coming" : null;
}

/** The refusal sentence, or null when the status is allowed. */
export function statusRefusal(
  key: string,
  status: ChipStatus,
  addOns: Readonly<Record<AddOnId, { launchState: string }>> = ADD_ONS,
): string | null {
  return codeCeiling(key, addOns) === "coming" && status !== "coming"
    ? `The product code marks this as not built yet (its add-on is not on sale), so it can only be shown as Coming. Ship it first, then change the chip.`
    : null;
}

export const LOCALE_KEYS: readonly string[] = ["en", "ar", "ru"];
export const noteProblem = (notes: unknown): string | null => {
  if (notes === undefined) return null;
  if (!notes || typeof notes !== "object" || Array.isArray(notes))
    return "notes is an object with en, ar and ru text";
  for (const [k, v] of Object.entries(notes)) {
    if (!(LOCALE_KEYS as readonly string[]).includes(k))
      return `notes.${k} is not a language (en, ar, ru)`;
    if (typeof v !== "string" || [...v].length > 200)
      return `notes.${k} is text of at most 200 characters`;
  }
  return null;
};
