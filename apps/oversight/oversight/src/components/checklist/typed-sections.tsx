import type { VisitChecklist } from "@academorix/oversight-api";

import { ChecklistItemCard } from "@/components/checklist/item-card";
import type { TypedView } from "@/components/checklist/use-typed";
import { useChecklistWords } from "@/components/checklist/use-words";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/**
 * The visit's items by section, each answered by its type: the body of the checklist on the tablet and on the
 * phone (`compact`). A section is anchored (`section-<key>`) so the tablet's list of sections can jump to it.
 */
export function TypedSections({
  checklist,
  typed,
  canAnswer,
  compact = false,
  onRecordFinding,
  onAddEvidence,
  onAmend,
}: {
  checklist: VisitChecklist;
  typed: TypedView;
  canAnswer: boolean;
  compact?: boolean;
  onRecordFinding: (itemKey: string) => void;
  onAddEvidence: (itemKey: string) => void;
  onAmend?: (itemKey: string) => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useChecklistWords();
  return (
    <>
      {typed.sections.map((s) => (
        <section
          key={s.key}
          className={
            compact
              ? "rounded-surface bg-surface p-3.5 shadow-surface"
              : "scroll-mt-24 rounded-surface bg-surface p-4 shadow-surface sm:p-5"
          }
          id={`section-${s.key}`}
        >
          <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="type-section-title">{words.section(s.key)}</h2>
            <span className="text-sm text-muted">
              {t("oversight.field.section.count", {
                answered: n(s.answered),
                items: n(s.items.length),
              })}
            </span>
          </header>
          <ul className="divide-y divide-separator">
            {s.items.map((state) => (
              <ChecklistItemCard
                key={state.item.key}
                canAnswer={canAnswer}
                checklist={checklist}
                compact={compact}
                fact={typed.facts.get(state.item.key)}
                packVersionId={typed.pack.packRef.packVersionId}
                state={state}
                onAddEvidence={onAddEvidence}
                {...(onAmend ? { onAmend } : {})}
                onRecordFinding={onRecordFinding}
              />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
