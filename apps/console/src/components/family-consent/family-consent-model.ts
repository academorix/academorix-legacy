import {
  familyConsentStepMode,
  type FamilyConsentState,
  type FamilyConsentStatusView,
} from "@academorix/domain";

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
