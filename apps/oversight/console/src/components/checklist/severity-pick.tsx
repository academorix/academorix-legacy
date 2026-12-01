import type { ChecklistPackItem, FindingSeverity } from "@academorix/oversight-api";
import { Lock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { SeverityChip } from "@/components/checklist/chips";
import { useChecklistWords } from "@/components/checklist/use-words";
import { ChoiceCards, CountedText } from "@/components/fields/fields";
import { RAISE_REASON_MAX, raisesTo } from "@/functions/checklist-items.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

export interface RaiseDraft {
  /** The severity the inspector proposes: `null` keeps the pack's. */
  to: FindingSeverity | null;
  reason: string;
}

/**
 * The severity of a finding on a pack item (owner question 3, assumed): the PACK's severity and reply time are
 * shown and are what is written; the inspector can only propose a RAISE, never a lower one, and a raise needs a
 * reason (it is written under the finding's own words, and the finding says the severity was raised).
 */
export function SeverityFromPack({
  item,
  raise,
  onRaise,
  reasonError,
  ruleLine,
}: {
  item: ChecklistPackItem;
  raise: RaiseDraft;
  onRaise: (next: RaiseDraft) => void;
  /** Why the reason cannot be accepted. */
  reasonError?: string;
  /** The reply time of a severity, from the visit's own rules ("Critical: 24 hours"). */
  ruleLine: (severity: FindingSeverity) => string;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useChecklistWords();
  const options = raisesTo(item.severity);
  const raising = raise.to !== null;
  return (
    <section aria-label={t("oversight.checklist.severity.title")} className="space-y-3">
      <div className="space-y-1.5">
        <h3 className="text-sm font-medium">{t("oversight.checklist.severity.title")}</h3>
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <SeverityChip severity={raising ? raise.to! : item.severity} />
          <span className="text-muted">{raising ? ruleLine(raise.to!) : words.ifNotMet(item)}</span>
        </p>
        <p className="flex items-start gap-1.5 text-xs text-muted">
          <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {raising
            ? t("oversight.checklist.severity.raisedNote", { pack: words.severity(item.severity) })
            : t("oversight.checklist.severity.packNote", { pack: words.severity(item.severity) })}
        </p>
      </div>

      {options.length === 0 ? (
        <p className="text-xs text-muted">{t("oversight.checklist.severity.highest")}</p>
      ) : raising ? (
        <div className="space-y-3">
          <ChoiceCards
            columns={options.length === 1 ? 1 : 2}
            label={t("oversight.checklist.severity.raiseTo")}
            options={options.map((s) => ({ id: s, label: words.severity(s) }))}
            value={raise.to}
            onChange={(to) => onRaise({ ...raise, to })}
          />
          <CountedText
            counter={t("oversight.checklist.severity.reasonCounter", {
              count: n(raise.reason.length),
              max: n(RAISE_REASON_MAX),
            })}
            description={t("oversight.checklist.severity.reasonHint")}
            errorMessage={reasonError}
            label={t("oversight.checklist.severity.reason")}
            max={RAISE_REASON_MAX}
            rows={2}
            value={raise.reason}
            onChange={(reason) => onRaise({ ...raise, reason })}
          />
          <Button size="sm" variant="ghost" onPress={() => onRaise({ to: null, reason: "" })}>
            {t("oversight.checklist.severity.keep")}
          </Button>
        </div>
      ) : (
        <Button
          size="sm"
          variant="secondary"
          onPress={() => onRaise({ to: options[0] ?? null, reason: "" })}
        >
          {t("oversight.checklist.severity.raise")}
        </Button>
      )}
    </section>
  );
}
