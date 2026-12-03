import {
  familyConsentStepMode,
  type FamilyConsentState,
  type FamilyConsentStatusView,
} from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * First-use family consent in the console (owner decision of 27 Nov 2026, FIG-88). Pure rules for
 * the gate and the read-only report; the screens draw what these say. Every decision is the
 * server's answer (`GET /safety/family-consent`: `blocking`, `canRecord`; the report's `state`),
 * never recomputed here (AGENTS rule 5).
 */

/**
 * What the console shows a signed-in member:
 *  - `wait`: the answer is not in yet (the console does not open behind the step);
 *  - `step`: the blocking consent step (first answer, or a new version);
 *  - `read_only`: the step explains that no answer can be recorded, with "Continue for now";
 *  - `console`: the console as usual (no child here, consent given, or the read-only note seen
 *    in this tab). A failed read never locks anyone out: the server still refuses the gated
 *    features on its own.
 */
export type ConsoleFamilyConsentGate = "wait" | "step" | "read_only" | "console";

export function consoleFamilyConsentGate(
  q: {
    data?: Pick<FamilyConsentStatusView, "state" | "blocking" | "canRecord">;
    isPending: boolean;
    isError: boolean;
  },
  readOnlySeen: boolean,
): ConsoleFamilyConsentGate {
  if (q.isError) return "console";
  if (!q.data) return q.isPending ? "wait" : "console";
  const mode = familyConsentStepMode(q.data);
  if (mode === "first" || mode === "again") return "step";
  if (mode === "read_only") return readOnlySeen ? "console" : "read_only";
  return "console";
}

/** The report's status word for a family, as a catalogue key suffix and a tone. */
export function familyConsentReportWord(state: Exclude<FamilyConsentState, "not_needed">): {
  word: "given" | "askAgain" | "required";
  tone: "success" | "warning" | "muted";
} {
  if (state === "given") return { word: "given", tone: "success" };
  if (state === "ask_again") return { word: "askAgain", tone: "warning" };
  return { word: "required", tone: "muted" };
}

/** Sort order of the status column: who still has to answer comes first. */
export const FAMILY_CONSENT_STATE_ORDER: Readonly<
  Record<Exclude<FamilyConsentState, "not_needed">, number>
> = { required: 0, ask_again: 1, given: 2 };

/** What the report's search matches: the guardian's and the children's names. */
export function familyConsentRowSearch(row: {
  guardianName: string;
  children: readonly { athleteName: string }[];
}): string {
  return [row.guardianName, ...row.children.map((c) => c.athleteName)].join(" ");
}

/** Families still to answer (not given, or asked again) out of the report's totals. */
export const familyConsentOutstanding = (t: { askAgain: number; required: number }): number =>
  t.askAgain + t.required;

/** Which version of the consent step is on screen (from `familyConsentStepMode` and the version). */
export type FamilyConsentStepView = {
  /** The consent version changed: "asked again" wording. */
  again: boolean;
  /** No answer can be recorded here: the read-only note and "Continue for now". */
  readOnly: boolean;
  /** This tab carries older words than the server asks for: the reload notice. */
  outdated: boolean;
};

/**
 * The catalogue keys of the consent step's own words in one view (ACA-3029): the header, the
 * documents heading and version line, and what the step offers (agree, reload or continue). The
 * points and document names are the step's `POINTS` and `DOCUMENT_LABEL`, added by the step. The
 * step passes all of them to `pendingReviewLine`, so a reader whose language has no reviewed
 * consent text (legal-fallback.keys) sees the "translation pending review" line with the approved
 * English, like every other legal-fallback screen (ACA-2987).
 *
 * @param view - which version of the step is on screen.
 * @returns the keys, in screen order.
 */
export function familyConsentStepWordKeys(view: FamilyConsentStepView): AcademorixMessageKey[] {
  const action: AcademorixMessageKey[] = view.readOnly
    ? ["familyConsent.readOnly.body", "familyConsent.readOnly.continue"]
    : view.outdated
      ? ["familyConsent.outdated.webTitle", "familyConsent.outdated.webBody"]
      : ["familyConsent.agree.label", "familyConsent.agree.continue"];
  return [
    "familyConsent.step.eyebrow",
    view.again ? "familyConsent.step.titleAgain" : "familyConsent.step.title",
    view.again ? "familyConsent.step.introAgain" : "familyConsent.step.intro",
    "familyConsent.documents",
    "familyConsent.step.version",
    ...action,
  ];
}
