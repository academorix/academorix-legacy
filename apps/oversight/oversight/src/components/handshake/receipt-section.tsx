import type { VisitChecklist } from "@academorix/oversight-api";
import { useCallback, useState } from "react";

import { ChoiceCards } from "@/components/fields/fields";
import { HandshakeCard } from "@/components/handshake/inspector-handshake";
import { RepresentativeFields } from "@/components/handshake/representative-fields";
import { Notice } from "@/components/notice/notice";
import {
  closePartOf,
  RECEIPT_CHOICES,
  type ClosePart,
  type ReceiptChoice,
  type RepresentativeProblem,
  type SignedOn,
} from "@/functions/handshake.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * What the academy did at the close, on the inspector's sign-off (INSPECTION-END-TO-END.md section 8): the close
 * handshake, then "Received" (the academy saw the findings, never "agreed"), "Declined" or "Refused to sign" (recorded;
 * it never stops the close). The academy signs on its own screen, or the inspector hands over the phone: the weakest
 * form, said so and marked for review, with who held the phone.
 */

export interface ReceiptDraft {
  choice: ReceiptChoice;
  signedOn: SignedOn;
  role: string | null;
  name: string;
}

export interface ReceiptState {
  draft: ReceiptDraft;
  problems: readonly RepresentativeProblem[];
  set: (patch: Partial<ReceiptDraft>) => void;
  /** What the sign-off sends for the academy, or `null` (with the problems shown) while the form is not whole. */
  resolve: () => ClosePart | null;
}

export function useReceiptDraft(): ReceiptState {
  const [draft, setDraft] = useState<ReceiptDraft>({
    choice: "received",
    signedOn: "academy_screen",
    role: null,
    name: "",
  });
  const [problems, setProblems] = useState<readonly RepresentativeProblem[]>([]);
  const set = useCallback((patch: Partial<ReceiptDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setProblems([]);
  }, []);
  const resolve = useCallback((): ClosePart | null => {
    const result = closePartOf(draft);
    if (result.ok) return result.part;
    setProblems(result.problems);
    return null;
  }, [draft]);
  return { draft, problems, set, resolve };
}

export function ReceiptSection({
  checklist,
  receipt,
  onDirty,
}: {
  checklist: VisitChecklist;
  receipt: ReceiptState;
  onDirty?: (dirty: boolean) => void;
}) {
  const { t } = useI18n();
  const { draft, problems, set } = receipt;
  const phone = draft.choice === "received" && draft.signedOn === "this_phone";
  const change = (patch: Partial<ReceiptDraft>) => {
    set(patch);
    onDirty?.(true);
  };
  return (
    <div className="space-y-3">
      <HandshakeCard
        inline
        checklist={checklist}
        phase="close"
        onHandPhone={() => change({ choice: "received", signedOn: "this_phone" })}
      />
      <ChoiceCards
        label={t("oversight.handshake.receipt.label")}
        options={RECEIPT_CHOICES.map((id) => ({
          id,
          label: t(`oversight.handshake.receipt.${id}`),
          description: t(`oversight.handshake.receipt.${id}Hint`),
        }))}
        value={draft.choice}
        onChange={(choice) => change({ choice })}
      />
      {draft.choice === "received" ? (
        <ChoiceCards
          columns={2}
          label={t("oversight.handshake.signedOn.label")}
          options={[
            {
              id: "academy_screen",
              label: t("oversight.handshake.signedOn.academy_screen"),
              description: t("oversight.handshake.signedOn.academy_screenHint"),
            },
            {
              id: "this_phone",
              label: t("oversight.handshake.signedOn.this_phone"),
              description: t("oversight.handshake.signedOn.this_phoneHint"),
            },
          ]}
          value={draft.signedOn}
          onChange={(signedOn) => change({ signedOn })}
        />
      ) : null}
      {phone ? (
        <div className="space-y-3">
          <Notice kind="warning" role="note" title={t("oversight.handshake.hand.flag")}>
            {t("oversight.handshake.hand.flagWhy")}
          </Notice>
          <RepresentativeFields
            name={draft.name}
            problems={problems}
            role={draft.role}
            onName={(name) => change({ name })}
            onRole={(role) => change({ role })}
          />
        </div>
      ) : null}
    </div>
  );
}
