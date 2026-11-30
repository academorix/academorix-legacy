import type { ChecklistAnswer } from "@academorix/oversight-api";
import { Check } from "@gravity-ui/icons";

import { useChecklistWords } from "@/components/checklist/use-words";
import type { AnswerControlProps } from "@/components/checklist/types";
import { Segment } from "@/components/field-kit/field-kit";
import { CountedText } from "@/components/fields/fields";
import { REASON_MAX } from "@/functions/checklist-draft.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

const OUTCOMES: readonly ChecklistAnswer[] = ["met", "not_met", "not_seen", "not_applicable"];

/**
 * The classic four answers (family `outcome`). Met and not met are one tap and save at once; "not seen" and "not
 * applicable" ask for the reason first (the pack's rule, the close refuses them without one) and have a Save button.
 */
export function OutcomeAnswer({
  item,
  draft,
  onChange,
  commit,
  problem,
  disabled,
  compact,
}: AnswerControlProps) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useChecklistWords();
  const name = words.itemName(item);
  const needsReason = draft.outcome === "not_seen" || draft.outcome === "not_applicable";
  return (
    <div className="space-y-2.5">
      <Segment
        aria-label={t("oversight.field.answer.label", { item: name })}
        className={compact ? "w-full" : undefined}
        isDisabled={disabled}
        selectedKey={draft.outcome}
        size="sm"
        onSelectionChange={(key: unknown) => {
          const next = OUTCOMES.find((a) => a === key);
          if (!next) return;
          if (next === "met" || next === "not_met") commit({ outcome: next, reason: "" });
          else onChange({ outcome: next });
        }}
      >
        {OUTCOMES.map((a) => (
          <Segment.Item key={a} aria-label={words.answer(a)} id={a}>
            {draft.outcome === a ? <Check aria-hidden className="size-3.5 shrink-0" /> : null}
            {compact && a === "not_applicable"
              ? t("oversight.field.answer.short.not_applicable")
              : words.answer(a)}
          </Segment.Item>
        ))}
      </Segment>
      {needsReason ? (
        <CountedText
          counter={t("oversight.checklist.reason.counter", {
            count: n(draft.reason.length),
            max: n(REASON_MAX),
          })}
          description={t("oversight.checklist.reason.hint")}
          errorMessage={problem?.field === "reason" ? words.problem(problem) : undefined}
          label={t(
            draft.outcome === "not_seen"
              ? "oversight.checklist.reason.notSeen"
              : "oversight.checklist.reason.notApplicable",
          )}
          max={REASON_MAX}
          rows={2}
          value={draft.reason}
          onChange={(reason) => onChange({ reason })}
        />
      ) : null}
    </div>
  );
}
