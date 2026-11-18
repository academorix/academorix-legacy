import type { AthleteStatusAction } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import { useT } from "@/lib/i18n";

import { DecisionDialog } from "../crud/decision-dialog";

/*
 * Suspend / reactivate / archive — one confirmation for a single athlete (profile) and
 * for a selection (bulk). Suspend and archive need a reason; it's recorded on the
 * athlete's lifecycle history and shown on the timeline.
 */

/** Catalog keys — translate with `t()`. */
export const STATUS_ACTION_LABEL: Readonly<Record<AthleteStatusAction, AcademorixMessageKey>> = {
  suspend: "console.athletes.statusAction.suspend",
  reactivate: "console.athletes.statusAction.reactivate",
  archive: "console.athletes.statusAction.archive",
};

export const STATUS_ACTION_PAST: Readonly<Record<AthleteStatusAction, AcademorixMessageKey>> = {
  suspend: "console.athletes.statusAction.suspended",
  reactivate: "console.athletes.statusAction.reactivated",
  archive: "console.athletes.statusAction.archived",
};

const BODY: Readonly<Record<AthleteStatusAction, AcademorixMessageKey>> = {
  suspend: "console.athletes.statusAction.suspendBody",
  reactivate: "console.athletes.statusAction.reactivateBody",
  archive: "console.athletes.statusAction.archiveBody",
};

export function StatusActionDialog({
  action,
  subject,
  reasonRequired,
  isOpen,
  onOpenChange,
  onConfirm,
}: {
  action: AthleteStatusAction | null;
  /** "Adam Saleh" or "3 athletes". */
  subject: string;
  reasonRequired: boolean;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** Resolve to close; throw to keep the dialog open with the error shown. */
  onConfirm: (reason: string) => Promise<void>;
}) {
  const t = useT();
  if (!action) return null;
  const label = t(STATUS_ACTION_LABEL[action]);
  return (
    <DecisionDialog
      body={t(BODY[action])}
      cancelLabel={t("console.athletes.common.cancel")}
      confirmLabel={label}
      isOpen={isOpen}
      neutralVariant="secondary"
      note={
        action === "reactivate"
          ? undefined
          : {
              label: t("console.athletes.statusAction.reason"),
              hint: t("console.athletes.statusAction.reasonHint"),
              required: reasonRequired,
              requiredMessage: t("console.athletes.statusAction.reasonRequired"),
            }
      }
      title={t("console.athletes.statusAction.heading", { action: label, subject })}
      tone={action === "reactivate" ? "default" : "danger"}
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
    />
  );
}
