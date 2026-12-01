import type { ChecklistAnswer, ChecklistPackItem } from "@academorix/oversight-api";
import { Camera, CircleCheck, CircleExclamation } from "@gravity-ui/icons";

import { useChecklistWords } from "@/components/checklist/use-words";
import { StatusChip } from "@/components/kit-console/status-chip";
import { evidenceStatus } from "@/functions/checklist-items.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/**
 * What an item asks to be attached, shown on the item and again before the sign-off: never, always, or when the
 * answer is not met; of which kinds, how many it holds, how many it has, and whether the visit can close without
 * more. The rule is the pack's; this only says it.
 */
export function EvidenceRule({
  item,
  outcome,
  files,
}: {
  item: ChecklistPackItem;
  outcome: ChecklistAnswer | null;
  files: number;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useChecklistWords();
  const status = evidenceStatus(item, outcome, files);
  if (status.rule === "never" && files === 0) return null;
  const kinds = status.types.map((k) => words.evidenceType(k));
  const rule = t(`oversight.checklist.evidence.${status.rule}`, {
    kinds: kinds.join(", "),
    max: n(status.max),
  });
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
      {status.required ? (
        <StatusChip
          icon={CircleExclamation}
          label={t("oversight.checklist.evidence.missing")}
          tone="warning"
        />
      ) : status.have > 0 ? (
        <StatusChip
          icon={CircleCheck}
          label={t("oversight.checklist.evidence.attached", { count: status.have })}
          tone="success"
        />
      ) : (
        <Camera aria-hidden className="size-3.5 shrink-0" />
      )}
      <span>{rule}</span>
    </p>
  );
}
