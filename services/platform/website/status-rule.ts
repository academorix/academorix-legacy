// Academorix file contract:
// Purpose: status rule, part of this unit.
// Boundary: what status-rule declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { ADD_ONS, type AddOnId } from "@academorix/domain";

/*
 * Status chips, the pure part. The domain has no module catalogue that says "built / not built"
 * (module flags are pilot switches, not build state). What the code does say is each add-on's
 * `launchState` (pricing-catalogue.ts): only `live` is sold today; `soon` / `after_launch` are not
 * built. A chip that stands for such an add-on may never be set to Live or Beta; keys with no
 * code evidence have no ceiling (the operator decides).
 *
 * One exception, written down: `OWNER_LIVE_OVERRIDES` (owner decision, 2026-11-16).
 */

export type ChipStatus = "live" | "beta_invite" | "coming";
export const STATUSES: readonly ChipStatus[] = ["live", "beta_invite", "coming"];

/** Topic chips that stand for a priced add-on (a page about several things, like /white-label, is not one). */
export const ADD_ON_CHIPS: Readonly<Record<string, AddOnId>> = {
  "/white-label#white-label": "white_label",
  "/white-label#own-email-sender": "email_sender",
  "/product/setup#guided-onboarding": "guided_onboarding",
  "/product/marketing#ads": "ads_connector",
  "/pricing/add-ons/own-domain": "own_domain",
  "/pricing/add-ons/payroll-wps": "payroll",
};

/**
 * Owner decision 2026-11-16: every add-on is day one, so every add-on page (and every topic chip that
 * stands for one) says Live ("the release will contain them and the price book must say so"). The code
 * price book still has `launchState: "soon"` for most of them and no entry at all for video analysis,
 * Showcase studio, Shop and Workforce, so the ceiling would otherwise force Coming. The ceiling honours
 * this list instead of ignoring the keys: migration 5 seeds these chips Live, and an operator may keep
 * them Live. `addOn` is the price-book entry the key stands for (null: none, or the code already sells
 * it). When the build lane sets `launchState: "live"` (and adds the missing add-ons to the price book,
 * Workforce as `operations`) the entry is redundant: `staleOverrides()` names it and status-rule.test.ts
 * fails until the entry is deleted. Delete the whole list then; nothing else changes.
 */
export const OWNER_LIVE_OVERRIDES: Readonly<Record<string, { addOn: AddOnId | null }>> = {
  // The sixteen add-on pages (/pricing/add-ons/<slug>), in the landing's order.
  "/pricing/add-ons/own-domain": { addOn: "own_domain" },
  "/pricing/add-ons/white-label": { addOn: "white_label" },
  "/pricing/add-ons/email-sender": { addOn: "email_sender" },
  "/pricing/add-ons/whatsapp-number": { addOn: "whatsapp_number" },
  "/pricing/add-ons/sms-sender": { addOn: "sms_sender_ae" },
  "/pricing/add-ons/store-app": { addOn: "branded_app" },
  "/pricing/add-ons/video-analysis": { addOn: null },
  "/pricing/add-ons/payroll-wps": { addOn: "payroll" },
  // E-signatures is already `live` in the code: no override is needed (the chip has no ceiling).
  "/pricing/add-ons/e-signatures": { addOn: null },
  // Developer API is already `live` in the code too.
  "/pricing/add-ons/developer-api": { addOn: null },
  "/pricing/add-ons/live-streaming": { addOn: "live_streaming" },
  "/pricing/add-ons/ads-connector": { addOn: "ads_connector" },
  "/pricing/add-ons/background-check": { addOn: "background_checks" },
  "/pricing/add-ons/showcase-studio": { addOn: null },
  "/pricing/add-ons/shop": { addOn: null },
  // Workforce was Operations (owner, 16 Nov, D2); its price-book id will be `operations`.
  "/pricing/add-ons/workforce": { addOn: null },
  // The topic chips that stand for an add-on, on the pages that sell it.
  "/white-label#white-label": { addOn: "white_label" },
  "/white-label#own-email-sender": { addOn: "email_sender" },
  "/product/marketing#ads": { addOn: "ads_connector" },
  "/product/setup#guided-onboarding": { addOn: "guided_onboarding" },
};

/** Override keys whose add-on the code now sells (`live`): the override is no longer needed, delete it. */
export function staleOverrides(): string[] {
  return Object.entries(OWNER_LIVE_OVERRIDES)
    .filter(([, o]) => o.addOn !== null && ADD_ONS[o.addOn].launchState === "live")
    .map(([k]) => k);
}

/** `coming` when the code marks the thing not built; null when the code has no opinion. */
export function codeCeiling(key: string): "coming" | null {
  if (key in OWNER_LIVE_OVERRIDES) return null;
  const id = ADD_ON_CHIPS[key];
  if (!id) return null;
  const s = ADD_ONS[id].launchState;
  return s === "soon" || s === "after_launch" ? "coming" : null;
}

/** The refusal sentence, or null when the status is allowed. */
export function statusRefusal(key: string, status: ChipStatus): string | null {
  return codeCeiling(key) === "coming" && status !== "coming"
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
