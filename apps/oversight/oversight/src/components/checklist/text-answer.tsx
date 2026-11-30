import { useChecklistWords } from "@/components/checklist/use-words";
import type { AnswerControlProps } from "@/components/checklist/types";
import { CountedText } from "@/components/fields/fields";
import { TEXT_MAX } from "@/functions/checklist-draft.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/**
 * A written answer (family `text`): a text or a note, up to 2,000 characters, which refuses a person (a name, an
 * email address, a date of birth) before it is saved, as the server does.
 */
export function TextAnswer({ item, draft, onChange, problem, disabled }: AnswerControlProps) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useChecklistWords();
  return (
    <CountedText
      counter={t("oversight.checklist.text.counter", {
        count: n(draft.text.length),
        max: n(TEXT_MAX),
      })}
      description={t("oversight.checklist.text.hint")}
      errorMessage={problem?.field === "main" ? words.problem(problem) : undefined}
      label={t("oversight.field.answer.label", { item: words.itemName(item) })}
      max={TEXT_MAX}
      rows={4}
      value={draft.text}
      onChange={(text) => !disabled && onChange({ text })}
    />
  );
}
