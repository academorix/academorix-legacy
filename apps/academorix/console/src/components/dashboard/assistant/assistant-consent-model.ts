import type { AiPermissionPreset } from "@academorix/domain";

/*
 * The Assistant's first-open choice (R1-09, decision 6). Pure rules, so "asked once" is tested
 * without a browser.
 *
 * The choice is the person's `ai.permissions` preset: the server reads it on every turn and only
 * ever narrows what the academy's ceiling and the person's role allow (services/academorix/
 * assistant/permissions.ts, `aiPermissionsFor`). The answer is recorded on the server too, in the
 * user-scope setting `ai.consent.answeredAt`, so the question is asked once per person on every
 * device and survives a reload.
 */

export const CONSENT_KEY = "ai.consent.answeredAt" as const;

/** The three answers, in the order they are offered. `ask_first` is "Read and act". */
export const CONSENT_CHOICES: readonly AiPermissionPreset[] = ["read_only", "ask_first", "custom"];

export type ConsentGate =
  /** Nothing to ask (AI is off or not for this person, or the server does not enforce choices). */
  | "skip"
  /** The server's answer has not arrived: show nothing that could flash the question. */
  | "loading"
  /** The server's answer failed: do not guess, do not skip. */
  | "error"
  /** Ask the question. */
  | "ask"
  /** Already answered: show the chat. */
  | "answered";

export interface ConsentInput {
  /** `features.permissions`: the server enforces the person's preset. */
  enforced: boolean | undefined;
  /** AI is off for the academy, or not for this role. */
  unavailable: boolean;
  pending: boolean;
  failed: boolean;
  /** The stored `ai.consent.answeredAt`. */
  answeredAt: unknown;
}

export function consentGate(i: ConsentInput): ConsentGate {
  if (i.unavailable) return "skip";
  if (i.enforced === undefined) return "loading";
  if (!i.enforced) return "skip";
  if (i.failed) return "error";
  if (i.pending) return "loading";
  return typeof i.answeredAt === "string" && i.answeredAt !== "" ? "answered" : "ask";
}

export interface ConsentFormInput {
  /** The person's saved preset once `ai.permissions` has loaded; undefined while it has not. */
  loadedPreset: AiPermissionPreset | undefined;
  /** What the person picked in this form, if anything. */
  picked: AiPermissionPreset | null;
  /** The user-scope settings (where `ai.consent.answeredAt` is written) have loaded. */
  settingsLoaded: boolean;
}

/**
 * The option shown selected: only the person's own pick. The form asks someone who has not
 * answered, and the server's preset for them is a default, not their choice, so nothing is chosen
 * (and Save stays off) until they choose (lead verdict N5(a)).
 */
export function consentSelection(i: ConsentFormInput): AiPermissionPreset | null {
  return i.picked;
}

/** Saving needs a chosen option and both answers loaded, so no preset is written blind. */
export function canSaveConsent(i: ConsentFormInput): boolean {
  return i.settingsLoaded && consentSelection(i) !== null;
}
