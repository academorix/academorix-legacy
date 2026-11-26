import type { ReactNode } from "react";

import { useT } from "@/lib/i18n";

import { DecisionDialog } from "../crud/decision-dialog";

export interface NoteDialogSpec {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  tone?: "danger" | "default";
  /** Omit for a plain confirmation. */
  note?: { label: string; required: boolean; description?: string };
  /** Resolve to close; throw to keep the dialog open with the error shown. */
  run: (note: string) => Promise<unknown>;
}

/**
 * A confirmation with an optional note (reject a transfer, remove a guardian, end an
 * enrollment). Controlled by `spec`: non-null opens it.
 */
export function NoteDialog({
  spec,
  onClose,
}: {
  spec: NoteDialogSpec | null;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <DecisionDialog
      body={spec?.body}
      cancelLabel={t("console.athletes.common.cancel")}
      confirmLabel={spec?.confirmLabel}
      isOpen={spec !== null}
      neutralVariant="secondary"
      note={
        spec?.note
          ? {
              name: "note",
              label: spec.note.label,
              hint: spec.note.description,
              required: spec.note.required,
              requiredMessage: t("console.athletes.note.required"),
            }
          : undefined
      }
      title={spec?.title}
      tone={spec?.tone === "danger" ? "danger" : "default"}
      onConfirm={(note) => (spec ? spec.run(note) : Promise.resolve())}
      onOpenChange={(open) => !open && onClose()}
    />
  );
}
