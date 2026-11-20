import { useT } from "@/lib/i18n";
import type { ReactNode } from "react";

import { DecisionDialog } from "./crud/decision-dialog";

/*
 * A confirmation that asks why — pause / cancel a membership, take a player off a roster,
 * cancel a private session. The reason is recorded on the audit trail. `extra` renders
 * above the reason (a switch, a picker) and is part of the same decision.
 */
export function ReasonDialog({
  isOpen,
  onOpenChange,
  title,
  body,
  confirmLabel,
  tone = "danger",
  reasonLabel,
  reasonHint,
  reasonRequired = true,
  requiredMessage,
  extra,
  onConfirm,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  tone?: "danger" | "default";
  reasonLabel?: string;
  reasonHint?: string;
  reasonRequired?: boolean;
  /** Shown when the required field is left empty (default: "Give a reason"). */
  requiredMessage?: string;
  extra?: ReactNode;
  /** Resolve to close; throw to keep the dialog open with the error shown. */
  onConfirm: (reason: string) => Promise<unknown>;
}) {
  const t = useT();
  return (
    <DecisionDialog
      body={body}
      cancelLabel={t("console.onb.banner.cancel")}
      confirmLabel={confirmLabel}
      extra={extra}
      isOpen={isOpen}
      note={{
        label: reasonLabel ?? t("console.reasonDialog.reason"),
        hint: reasonHint ?? t("console.reasonDialog.hint"),
        required: reasonRequired,
        requiredMessage: requiredMessage ?? t("console.athletes.statusAction.reasonRequired"),
        maxLength: 500,
      }}
      tall
      title={title}
      tone={tone}
      width={460}
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
    />
  );
}
