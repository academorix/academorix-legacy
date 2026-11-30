import { Disclosure } from "@heroui/react";

import { StatusChip } from "@/components/kit-console/status-chip";
import { CircleCheck, Clock, TriangleExclamation } from "@gravity-ui/icons";
import { useChecklistWords } from "@/components/checklist/use-words";
import { useAnswerSummary } from "@/components/checklist/answer-summary";
import type { HistoryEntry } from "@/functions/answer-ledger.function";
import { changesOf } from "@/functions/answer-ledger.function";
import type { ChecklistPackItem } from "@academorix/oversight-api";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

const STATE = {
  sent: { tone: "success", icon: CircleCheck },
  waiting: { tone: "warning", icon: Clock },
  failed: { tone: "danger", icon: TriangleExclamation },
} as const;

function Line({ entry, item }: { entry: HistoryEntry; item: ChecklistPackItem }) {
  const { t, text } = useI18n();
  const { date, time } = useFmt();
  const words = useChecklistWords();
  const summary = useAnswerSummary();
  const state = STATE[entry.state];
  const what =
    entry.change === "evidence"
      ? t("oversight.checklist.history.evidence")
      : entry.change === "first"
        ? t("oversight.checklist.history.first", { answer: summary(item, entry.value) })
        : entry.change === "outcome"
          ? t("oversight.checklist.history.outcome", {
              from: entry.before ? words.answer(entry.before) : t("oversight.field.answer.none"),
              to: entry.outcome ? words.answer(entry.outcome) : summary(item, entry.value),
            })
          : t("oversight.checklist.history.value", { answer: summary(item, entry.value) });
  return (
    <li className="space-y-1 py-2 text-sm">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium wrap-break-word">{what}</span>
        <StatusChip
          icon={state.icon}
          label={t(`oversight.checklist.history.state.${entry.state}`)}
          tone={state.tone}
        />
        {entry.kind === "amendment" ? (
          <StatusChip
            icon={TriangleExclamation}
            label={t("oversight.checklist.history.amended")}
            tone="warning"
          />
        ) : null}
      </p>
      <p className="text-xs text-muted">
        {t("oversight.checklist.history.who", {
          name: text(entry.by.name),
          date: date(entry.at.slice(0, 10)),
          time: time(entry.at),
        })}
      </p>
      {entry.reason ? (
        <p className="text-xs text-muted">
          {t("oversight.checklist.history.reason", { reason: entry.reason })}
        </p>
      ) : null}
      {entry.note ? <p className="text-xs text-muted">{entry.note}</p> : null}
    </li>
  );
}

/**
 * An item's history, newest first: who, when, what changed, and (after the close) the amendments with their reason.
 * It is the record THIS device holds; changes made on another device are on the server's record, and the line
 * under the list says so.
 */
export function AnswerHistory({
  item,
  history,
}: {
  item: ChecklistPackItem;
  history: readonly HistoryEntry[];
}) {
  const { t } = useI18n();
  if (history.length === 0) return null;
  const changes = changesOf(history);
  const ordered = [...history].reverse();
  return (
    <Disclosure className="rounded-surface border border-separator">
      <Disclosure.Heading>
        <Disclosure.Trigger className="flex min-h-11 w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-surface px-3 py-1.5 text-start text-sm">
          <Disclosure.Indicator className="ms-0 shrink-0" />
          <span className="font-medium">{t("oversight.checklist.history.title")}</span>
          <span className="text-muted">
            {t("oversight.checklist.history.count", { count: changes })}
          </span>
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        <Disclosure.Body className="px-3 pt-0 pb-2">
          <ol
            aria-label={t("oversight.checklist.history.title")}
            className="divide-y divide-separator"
          >
            {ordered.map((e) => (
              <Line key={e.key} entry={e} item={item} />
            ))}
          </ol>
          <p className="pt-1 text-xs text-muted">{t("oversight.checklist.history.device")}</p>
        </Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}
