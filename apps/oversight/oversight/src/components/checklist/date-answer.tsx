import { useChecklistWords } from "@/components/checklist/use-words";
import type { AnswerControlProps } from "@/components/checklist/types";
import { DayField } from "@/components/fields/fields";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/** A date (family `date`): a calendar day. The pack says when a date in the past counts as not met. */
export function DateAnswer({ item, draft, onChange, problem }: AnswerControlProps) {
  const { t } = useI18n();
  const { date } = useFmt();
  const words = useChecklistWords();
  return (
    <div className="max-w-xs space-y-1.5">
      <DayField
        isRequired
        description={item.pastDateIsNotMet ? t("oversight.checklist.date.pastNotMet") : undefined}
        errorMessage={problem?.field === "main" ? words.problem(problem) : undefined}
        label={t("oversight.field.answer.label", { item: words.itemName(item) })}
        onChange={(value) => onChange({ date: value })}
      />
      {draft.date ? (
        <p className="text-xs text-muted">
          {t("oversight.checklist.date.chosen", { date: date(draft.date) })}
        </p>
      ) : null}
    </div>
  );
}
