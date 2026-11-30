import type { ChecklistPackItem, ItemAnswer, ItemAnswerType } from "@academorix/oversight-api";

import { useChecklistWords } from "@/components/checklist/use-words";
import { stopwatchText } from "@/functions/checklist-draft.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

type Kind<K extends ItemAnswerType> = Extract<ItemAnswer, { kind: K }>;

/**
 * What an answer says, in a line: the words of each type, found by the answer's kind (a table, not a switch
 * in a screen). Nothing here names a person: a count is a number, a sample is how many files were checked.
 */
export function useAnswerSummary() {
  const { t, text } = useI18n();
  const { n, date } = useFmt();
  const words = useChecklistWords();
  const options = (item: ChecklistPackItem, ids: readonly string[]) =>
    ids
      .map((id) => item.options?.find((o) => o.id === id))
      .filter((o): o is NonNullable<typeof o> => o !== undefined)
      .map((o) => text(o.label))
      .join(", ");
  const lines: { [K in ItemAnswerType]: (item: ChecklistPackItem, value: Kind<K>) => string } = {
    outcome: (_i, v) =>
      v.reason ? `${words.answer(v.answer)}: ${v.reason}` : words.answer(v.answer),
    yes_no: (_i, v) => t(v.yes ? "oversight.checklist.yes" : "oversight.checklist.no"),
    choice: (i, v) => options(i, [v.optionId]),
    multi_choice: (i, v) => options(i, v.optionIds),
    number: (_i, v) => (v.unit ? `${n(v.n)} ${v.unit}` : n(v.n)),
    count: (_i, v) => n(v.n),
    stopwatch: (_i, v) =>
      v.laps.length
        ? t("oversight.checklist.summary.stopwatchLaps", {
            time: stopwatchText(v.ms),
            laps: n(v.laps.length),
          })
        : stopwatchText(v.ms),
    text: (_i, v) => v.text,
    note: (_i, v) => v.text,
    date: (_i, v) => date(v.date),
    photo: () => t("oversight.checklist.summary.photos"),
    video: () => t("oversight.checklist.summary.video"),
    voice: () => t("oversight.checklist.summary.voice"),
    sample: (_i, v) =>
      t("oversight.checklist.summary.sample", {
        met: n(v.checks.filter((c) => c.outcome === "met").length),
        total: n(v.checks.length),
      }),
    on_file: (_i, v) =>
      v.state === "confirmed"
        ? t("oversight.checklist.onFile.confirm")
        : v.reason
          ? `${t("oversight.checklist.onFile.dispute")}: ${v.reason}`
          : t("oversight.checklist.onFile.dispute"),
    scan: (_i, v) => v.code,
    signature: (_i, v) =>
      t(
        v.received
          ? "oversight.checklist.summary.received"
          : "oversight.checklist.summary.notReceived",
      ),
  };
  return (item: ChecklistPackItem, value: ItemAnswer): string =>
    (lines[value.kind] as (i: ChecklistPackItem, v: ItemAnswer) => string)(item, value);
}
