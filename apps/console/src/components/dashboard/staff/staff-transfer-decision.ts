import type { StaffTransferView } from "@academorix/api";

import type { useT } from "@/components/i18n/i18n";

import type { NoteDialogSpec } from "../athletes/note-dialog";
import { formatDate } from "../format";
import { staffDecisionCost, type StaffTransferDecision } from "./staff-assignments-model";

/*
 * The confirmation for approving, declining or cancelling a staff transfer, shared by Staff 360 →
 * Branches and the approvals inbox: it says when the staff member is told, and a decline needs a
 * note. `run` sends the decision; the server decides who may.
 */
export function transferDecisionSpec(
  t: ReturnType<typeof useT>,
  tr: StaffTransferView,
  decision: StaffTransferDecision,
  name: string,
  run: (note: string | null) => Promise<unknown>,
): NoteDialogSpec {
  const told =
    staffDecisionCost(decision, tr.status) === "people"
      ? ` ${t("console.staff.assignments.told", { name })}`
      : "";
  return {
    title: t(`console.staff.assignments.${decision}.title`, { branch: tr.toBranchName }),
    body: `${t(`console.staff.assignments.${decision}.body`, {
      name,
      date: formatDate(tr.effectiveOn),
    })}${told}`,
    confirmLabel: t(`console.staff.assignments.${decision}.confirm`),
    tone: decision === "approve" ? "default" : "danger",
    note:
      decision === "approve"
        ? undefined
        : {
            label: t(
              decision === "reject"
                ? "console.staff.assignments.reject.note"
                : "console.staff.assignments.cancel.note",
            ),
            required: decision === "reject",
          },
    run: async (note) => {
      await run(note || null);
    },
  };
}
