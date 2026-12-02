import type { InspectionRepresentativeRole } from "@academorix/api";

import type { AcademorixMessageKey } from "@/src/types/message.type";

/*
 * Confirming an inspector's visit (ACA-859, ACA-1975, ACA-2486): the eight digits shown on the
 * inspector's phone, the person's name and role as the inspector's record shows them, and the
 * words for the server's refusals. Pure. Whether this person may confirm is the server's answer
 * (`inspections.confirm`); the screen only hides the entry for a role the session says lacks it.
 */

/** The inspector's phone shows eight digits, renewed every few minutes. */
export const HANDSHAKE_CODE_LENGTH = 8;

/** The name the record shows: 1 to 80 characters. */
export const REPRESENTATIVE_NAME_MAX = 80;

export type VisitProblem = "code" | "name" | "nameLong" | "role";

/** What still stops the confirm, in the order the form shows it; empty when it can go. */
export function visitProblems(input: {
  code: string;
  name: string;
  role: InspectionRepresentativeRole | null;
}): VisitProblem[] {
  const out: VisitProblem[] = [];
  if (!/^\d{8}$/.test(input.code)) out.push("code");
  const name = input.name.trim();
  if (name.length === 0) out.push("name");
  else if (name.length > REPRESENTATIVE_NAME_MAX) out.push("nameLong");
  if (input.role === null) out.push("role");
  return out;
}

export const VISIT_PROBLEM_KEY: Record<VisitProblem, AcademorixMessageKey> = {
  code: "mobile.workforce.visit.problem.code",
  name: "mobile.workforce.visit.problem.name",
  nameLong: "mobile.workforce.visit.problem.nameLong",
  role: "mobile.workforce.visit.problem.role",
};

/** The person's own name as the record should show it: what they asked to be called, else their name. */
export function representativeNameOf(user: {
  firstName: string;
  lastName: string;
  preferredName?: string | null;
}): string {
  const preferred = user.preferredName?.trim();
  const full = `${user.firstName} ${user.lastName}`.trim();
  return (preferred || full).slice(0, REPRESENTATIVE_NAME_MAX);
}

export const ROLE_LABEL_KEY: Record<InspectionRepresentativeRole, AcademorixMessageKey> = {
  owner: "mobile.workforce.visit.role.owner",
  manager: "mobile.workforce.visit.role.manager",
  coach: "mobile.workforce.visit.role.coach",
  reception: "mobile.workforce.visit.role.reception",
  security: "mobile.workforce.visit.role.security",
  other: "mobile.workforce.visit.role.other",
};

/** A refusal shown on the form, by the server's stable code; null for any other answer. */
export type VisitRefusal =
  | "code_invalid"
  | "too_many"
  | "presence_refused"
  | "already_confirmed"
  | "not_allowed";

export function visitRefusalOf(code: string | null | undefined): VisitRefusal | null {
  switch (code) {
    case "oversight_code_invalid":
      return "code_invalid";
    case "rate_limited":
      return "too_many";
    case "oversight_presence_refused":
      return "presence_refused";
    case "oversight_already_confirmed":
      return "already_confirmed";
    case "missing_permission":
      return "not_allowed";
    default:
      return null;
  }
}

export const VISIT_REFUSAL_KEY: Record<VisitRefusal, AcademorixMessageKey> = {
  code_invalid: "mobile.workforce.visit.refusal.codeInvalid",
  too_many: "mobile.workforce.visit.refusal.tooMany",
  presence_refused: "mobile.workforce.visit.refusal.presenceRefused",
  already_confirmed: "mobile.workforce.visit.refusal.alreadyConfirmed",
  not_allowed: "mobile.workforce.visit.refusal.notAllowed",
};

/** The line under the success tick: how the person's presence was shown to the inspector. */
export function visitPresenceKey(
  presence: { method: "device" | "manual"; verified: boolean } | undefined,
): AcademorixMessageKey {
  if (!presence) return "mobile.workforce.visit.done.noCheck";
  if (presence.method === "manual") return "mobile.workforce.visit.done.manual";
  return presence.verified
    ? "mobile.workforce.visit.done.verified"
    : "mobile.workforce.visit.done.notVerified";
}
