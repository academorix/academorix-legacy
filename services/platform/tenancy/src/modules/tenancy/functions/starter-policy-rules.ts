import { coded } from "../../../../../../lib/errors";
import {
  isPolicyKind,
  MAX_POLICY_LENGTH,
  PLACEHOLDERS,
  unknownPlaceholders,
  type PolicyKind,
} from "./policy-templates";

/*
 * Rules for the starter policy records (`starter-policies.ts`), pure so the tests and the
 * endpoints share them. The server is the only authority: the Ops screen shows the same limits
 * but decides nothing.
 */

/** The language of every record today; Arabic is added when counsel has signed it off. */
export const STARTER_LOCALE = "en" as const;

/** Longest template: the policy cap minus room for the notice and the words filled in. */
export const TEMPLATE_MAX = MAX_POLICY_LENGTH - 2_000;

export const CHANGE_NOTE_MIN = 10;
export const CHANGE_NOTE_MAX = 500;

export function kindOrThrow(kind: string): PolicyKind {
  if (!isPolicyKind(kind))
    throw coded.invalidArgument("tenancy_starter_policy_kind_unknown", "unknown policy kind");
  return kind;
}

/**
 * A template's text: at least one visible character, within the length every policy is held to,
 * and only the placeholders the code can fill (an unknown word in braces would reach an academy's
 * draft as it is). Returns the text as stored (line endings normalised, trailing space trimmed).
 */
export function validBody(raw: unknown): string {
  if (typeof raw !== "string")
    throw coded.invalidArgument("tenancy_starter_policy_body_invalid", "the text is required");
  const body = raw.replace(/\r\n?/g, "\n").trimEnd();
  if (body.trim() === "")
    throw coded.invalidArgument("tenancy_starter_policy_body_invalid", "the text is required");
  // Room is left under the policy cap for the notice and the words filled in at an academy.
  if (body.length > TEMPLATE_MAX)
    throw coded.invalidArgument(
      "tenancy_starter_policy_body_invalid",
      `the text is at most ${TEMPLATE_MAX} characters`,
    );
  // Any braces that are not exactly one of the words ({academy_name}, {{academyName}}, {academy name})
  // would reach an academy as typed: refused.
  const stray = [...body.matchAll(/\{+[^{}]*\}+/g)]
    .map((m) => m[0])
    .filter(
      (w) =>
        !(PLACEHOLDERS as readonly string[]).includes(w.slice(1, -1)) || !/^\{[^{}]+\}$/.test(w),
    );
  if (stray.length > 0)
    throw coded.invalidArgument(
      "tenancy_starter_policy_body_invalid",
      `${stray[0]} is not one of the words ${PLACEHOLDERS.map((p) => `{${p}}`).join(", ")}`,
    );
  const bad = unknownPlaceholders(body);
  if (bad.length > 0)
    throw coded.invalidArgument(
      "tenancy_starter_policy_body_invalid",
      `unknown placeholder ${bad.map((b) => `{${b}}`).join(", ")}; use ${PLACEHOLDERS.map((p) => `{${p}}`).join(", ")}`,
    );
  return body;
}

/** Why the version changed, 10 to 500 characters (kept with the version). */
export function validNote(raw: unknown): string {
  const note = typeof raw === "string" ? raw.trim() : "";
  if (note.length < CHANGE_NOTE_MIN || note.length > CHANGE_NOTE_MAX)
    throw coded.invalidArgument(
      "tenancy_starter_policy_body_invalid",
      `say what changed, ${CHANGE_NOTE_MIN} to ${CHANGE_NOTE_MAX} characters`,
    );
  return note;
}

/** Counsel's name and the reference of their approval (an email subject, a matter number). */
export function validCounsel(
  nameRaw: unknown,
  referenceRaw: unknown,
): { name: string; reference: string } {
  const name = typeof nameRaw === "string" ? nameRaw.trim() : "";
  const reference = typeof referenceRaw === "string" ? referenceRaw.trim() : "";
  if (name.length < 2 || name.length > 120 || reference.length < 2 || reference.length > 200)
    throw coded.invalidArgument(
      "tenancy_starter_policy_counsel_needed",
      "name counsel (2 to 120 characters) and give the reference of their approval (2 to 200)",
    );
  return { name, reference };
}

/**
 * The two-person rule: whoever last edited a draft cannot record counsel's approval of it. (The
 * person who recorded it is kept on the version, so the trail shows both.)
 */
export function assertDifferentOperator(draftedBy: string, approver: string): void {
  if (draftedBy === approver)
    throw coded.failedPrecondition(
      "tenancy_starter_policy_approver_must_differ",
      "another operator records counsel's approval of a text you wrote",
    );
}
