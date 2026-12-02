import type {
  ChecklistAnswer,
  ChecklistPackItem,
  ChecklistSectionKey,
  EvidenceType,
  FindingSeverity,
  ItemAnswerType,
  ItemOption,
  TextRef,
} from "@academorix/oversight-api";

import type { Problem } from "@/functions/checklist-draft.function";
import { useI18n } from "@/components/i18n/i18n";
import { useTextRef } from "@/functions/text-ref.function";

/** The words of the field screens: an item, what an answer rests on, a section, a severity. */
export function useFieldWords() {
  const { t, td } = useI18n();
  const sentence = useTextRef();
  return {
    item: (textKey: string) => td(`oversight.field.item.${textKey}`, textKey),
    evidence: (ref: TextRef) => sentence("oversight.field.evidence.", ref),
    ask: (ref: TextRef) => sentence("oversight.field.ask.", ref),
    section: (key: ChecklistSectionKey) =>
      key === "open_findings"
        ? t("oversight.field.section.open_findings")
        : td(`oversight.pillar.${key}`, key),
    severity: (severity: FindingSeverity) => t(`oversight.finding.severity.${severity}`),
    answer: (answer: ChecklistAnswer) => t(`oversight.field.answer.${answer}`),
    kind: (kind: string) => td(`oversight.visit.kind.${kind}`, kind),
    /** A corrective action's title: one of its own, or a checklist item's (`item.<key>`). */
    title: (ref: TextRef) =>
      ref.key.startsWith("item.")
        ? td(`oversight.field.item.${ref.key.slice(5)}`, ref.key)
        : sentence("oversight.corrective.title.", ref),
    /** A sentence of a corrective action's story. */
    story: (ref: TextRef) => sentence("oversight.corrective.text.", ref),
  };
}

/**
 * The words of the checklist screens that are not one catalogue key: an item's wording (the app's own for
 * the sample world's core items, the pack's data for every other item), an option, an answer type, a problem,
 * what an item's evidence rule asks and what a "not met" gives, in the authority's terms.
 */
export function useChecklistWords() {
  const { t, text } = useI18n();
  const field = useFieldWords();
  return {
    ...field,
    /** An item's wording. */
    itemName: (item: Pick<ChecklistPackItem, "text" | "textKey" | "key">): string =>
      item.text ? text(item.text) : field.item(item.textKey ?? item.key),
    guidance: (item: Pick<ChecklistPackItem, "guidance">): string | null =>
      item.guidance ? text(item.guidance) : null,
    option: (option: ItemOption): string => text(option.label),
    type: (type: ItemAnswerType): string => t(`oversight.checklist.type.${type}`),
    problem: (problem: Problem): string => t(`oversight.checklist.problem.${problem.code}`),
    evidenceType: (type: EvidenceType): string => t(`oversight.checklist.evidenceType.${type}`),
    /** "If not met: Major, the academy replies within 14 days." from the pack's own severity and reply time. */
    ifNotMet: (item: Pick<ChecklistPackItem, "severity" | "replyDays" | "replyHours">): string => {
      const severity = t(`oversight.finding.severity.${item.severity}`);
      if (item.replyHours !== undefined)
        return t("oversight.checklist.ifNotMet.hours", { severity, hours: item.replyHours });
      if (item.replyDays !== undefined)
        return t("oversight.checklist.ifNotMet.days", { severity, days: item.replyDays });
      return t("oversight.checklist.ifNotMet.plain", { severity });
    },
  };
}
