import type { IntegrityLine } from "@academorix/oversight-api";
import { holdsAPerson } from "@academorix/oversight-api/privacy";

/*
 * The inspector's integrity line, asked at the sign-off, as pure functions (no React: the node test runs this file as
 * it is): what the form holds, why it cannot be sent, and the line as the contract carries it. It is required, it is
 * the inspector's own, and a declaration is a role and a few words, never a person.
 */

export const INTEGRITY_MAX = 300;

export interface IntegrityDraft {
  offered: "none" | "declared" | null;
  declaration: string;
}

export const emptyIntegrity = (): IntegrityDraft => ({ offered: null, declaration: "" });

/** Why the integrity line cannot be sent: nothing chosen, a declaration missing, too long, or naming a person. */
export function integrityProblem(
  d: IntegrityDraft,
): "choose" | "declaration" | "long" | "person" | null {
  if (!d.offered) return "choose";
  if (d.offered === "none") return null;
  const t = d.declaration.trim();
  if (!t) return "declaration";
  if (t.length > INTEGRITY_MAX) return "long";
  return holdsAPerson(t) ? "person" : null;
}

/** The line as the contract sends it. */
export const integrityOf = (d: IntegrityDraft): IntegrityLine | undefined =>
  d.offered === "none"
    ? { offered: "none" }
    : d.offered === "declared"
      ? { offered: "declared", declaration: d.declaration.trim() }
      : undefined;
