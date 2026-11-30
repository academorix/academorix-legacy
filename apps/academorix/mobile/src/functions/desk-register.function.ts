/*
 * The desk's register-athlete stepper (spec 054 wave 2, row 15.50): pure step rules, so they are
 * unit-testable. The stepper has no medical notes field by design (a desk is not the place for
 * special-category data); the family adds that after they claim the invite.
 */

export type RegisterStep = "child" | "guardian" | "review";
export const REGISTER_STEPS: readonly RegisterStep[] = ["child", "guardian", "review"];

export interface RegisterDraft {
  firstName: string;
  lastName: string;
  /** `YYYY-MM-DD`. */
  dateOfBirth: string;
  gender: "male" | "female" | "";
  guardianEmail: string;
  guardianFirstName: string;
  guardianLastName: string;
}

export const EMPTY_REGISTER_DRAFT: RegisterDraft = {
  firstName: "",
  lastName: "",
  dateOfBirth: "",
  gender: "",
  guardianEmail: "",
  guardianFirstName: "",
  guardianLastName: "",
};

export type RegisterIssue = "name" | "dateOfBirth" | "gender" | "email";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A real calendar day, today or earlier, within 100 years. */
export function validDateOfBirth(value: string, today = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return false;
  const year = today.getUTCFullYear();
  return d.getTime() <= today.getTime() && d.getUTCFullYear() >= year - 100;
}

/** What blocks leaving `step` forward; empty means the step is complete. */
export function stepIssues(
  step: RegisterStep,
  d: RegisterDraft,
  today = new Date(),
): RegisterIssue[] {
  const out: RegisterIssue[] = [];
  if (step === "child") {
    if (!d.firstName.trim() || !d.lastName.trim()) out.push("name");
    if (!validDateOfBirth(d.dateOfBirth, today)) out.push("dateOfBirth");
    if (!d.gender) out.push("gender");
  }
  if (step === "guardian" && !EMAIL.test(d.guardianEmail.trim())) out.push("email");
  return out;
}

/**
 * The quick-add's write options (ACA-722, MB-7): tried at once even when the phone thinks it is
 * offline, so a desk on a flaky connection sees the error instead of a write paused and sent later.
 */
export const QUICK_ADD_WRITE = { networkMode: "always" } as const;

/** The quick-add request body for a complete draft. */
export function quickAddBody(d: RegisterDraft) {
  const first = d.guardianFirstName.trim();
  const last = d.guardianLastName.trim();
  return {
    athlete: {
      firstName: d.firstName.trim(),
      lastName: d.lastName.trim(),
      dateOfBirth: d.dateOfBirth,
      gender: d.gender,
    },
    guardian: {
      email: d.guardianEmail.trim(),
      ...(first ? { firstName: first } : {}),
      ...(last ? { lastName: last } : {}),
    },
  };
}
