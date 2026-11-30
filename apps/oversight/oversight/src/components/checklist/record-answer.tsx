import { Input, TextField, FieldError } from "@heroui/react";

import { useChecklistWords } from "@/components/checklist/use-words";
import type { AnswerControlProps } from "@/components/checklist/types";
import { StatusChip } from "@/components/kit-console/status-chip";
import { ChoiceCards, CountedText } from "@/components/fields/fields";
import { FieldLabel } from "@/components/field-label/field-label";
import { CircleCheck, CircleExclamation, CircleXmark } from "@gravity-ui/icons";
import { REASON_MAX } from "@/functions/checklist-draft.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

const FACT = {
  in_date: { tone: "success", icon: CircleCheck },
  expiring: { tone: "warning", icon: CircleExclamation },
  missing: { tone: "danger", icon: CircleXmark },
} as const;

/**
 * A record on file or a scanned code (family `record`). A record: what the records say (read before the visit,
 * about adults and documents) and the inspector confirms it or disputes it with a reason. A scan: the code is
 * typed or pasted (the phone's camera reads it in the mobile app); the REGISTER decides what it means, so the
 * outcome shown here is provisional and the server's reading stands.
 */
export function RecordAnswer({
  item,
  draft,
  onChange,
  problem,
  disabled,
  fact,
}: AnswerControlProps) {
  const { t } = useI18n();
  const { n, date } = useFmt();
  const words = useChecklistWords();
  const label = t("oversight.field.answer.label", { item: words.itemName(item) });

  if (item.type === "scan")
    return (
      <TextField
        fullWidth
        isRequired
        className="max-w-sm"
        isDisabled={disabled}
        isInvalid={problem?.field === "main"}
        value={draft.text}
        onChange={(text) => onChange({ text })}
      >
        <FieldLabel>{label}</FieldLabel>
        <Input className="w-full font-mono text-base sm:text-sm" dir="ltr" />
        <p className="text-xs text-muted">{t("oversight.checklist.scan.hint")}</p>
        {problem?.field === "main" ? <FieldError>{words.problem(problem)}</FieldError> : null}
      </TextField>
    );

  const shown = fact ? FACT[fact.state] : null;
  return (
    <div className="space-y-3">
      {fact && shown ? (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <StatusChip
            icon={shown.icon}
            label={t(`oversight.checklist.onFile.${fact.state}`)}
            tone={shown.tone}
          />
          <span className="text-muted">
            {t("oversight.checklist.onFile.checked", { date: date(fact.checkedOn) })}
          </span>
        </p>
      ) : null}
      <ChoiceCards
        columns={2}
        label={label}
        options={[
          {
            id: "confirmed",
            label: t("oversight.checklist.onFile.confirm"),
            description: t("oversight.checklist.onFile.confirmHint"),
          },
          {
            id: "disputed",
            label: t("oversight.checklist.onFile.dispute"),
            description: t("oversight.checklist.onFile.disputeHint"),
          },
        ]}
        value={draft.record}
        onChange={(record) => !disabled && onChange({ record })}
      />
      {draft.record === "disputed" ? (
        <CountedText
          counter={t("oversight.checklist.reason.counter", {
            count: n(draft.reason.length),
            max: n(REASON_MAX),
          })}
          description={t("oversight.checklist.reason.hint")}
          errorMessage={problem?.field === "reason" ? words.problem(problem) : undefined}
          label={t("oversight.checklist.reason.disputed")}
          max={REASON_MAX}
          rows={2}
          value={draft.reason}
          onChange={(reason) => onChange({ reason })}
        />
      ) : null}
      {problem?.field === "main" ? (
        <p className="text-sm text-danger" role="alert">
          {words.problem(problem)}
        </p>
      ) : null}
    </div>
  );
}
