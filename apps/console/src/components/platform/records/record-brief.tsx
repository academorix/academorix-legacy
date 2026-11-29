import { aiNotForRole } from "@academorix/api";
import { useAssistantAvailability } from "@academorix/api/react";
import { CircleCheck, CircleExclamation, CircleInfo, TriangleExclamation } from "@gravity-ui/icons";
import { clsx } from "clsx";

import { useOptionalAssistant } from "@/components/dashboard/assistant/assistant-context";
import type { BriefTone, RecordBriefModel } from "@/components/dashboard/athletes/record-model";
import { useT } from "@/components/i18n/i18n";

import { AiAction } from "../ai-action";
import { AiMark } from "../ai-mark";
import { AiNotForRole } from "../ai-not-for-role";

/*
 * The Assistant's place on a record (ui.md, "The Assistant's fixed places"): a brief card at the
 * top of the overview, two or three lines the record already holds and up to three suggested
 * actions. A suggestion opens the Assistant with the question filled in and sent; it never acts
 * on its own. Where the server says AI is not for this role, the lines stay and the suggestions
 * give way to the quiet "not available" note. Built from `AiAction`, `AiMark` and
 * `AiNotForRole`; the lines are never written by a model.
 */

const TONE: Readonly<Record<BriefTone, { icon: typeof CircleInfo; className: string }>> = {
  default: { icon: CircleInfo, className: "text-muted" },
  success: { icon: CircleCheck, className: "text-success" },
  warning: { icon: TriangleExclamation, className: "text-warning" },
  danger: { icon: CircleExclamation, className: "text-danger" },
};

export function RecordBrief({
  brief,
  label,
  className,
}: {
  brief: RecordBriefModel;
  /** The card's accessible name ("About Sara"). */
  label: string;
  className?: string;
}) {
  const t = useT();
  const assistant = useOptionalAssistant();
  const availability = useAssistantAvailability(!!assistant);
  const blocked = aiNotForRole(availability.data);
  return (
    <section
      aria-label={label}
      className={clsx("rounded-surface border border-separator bg-surface p-4", className)}
      data-testid="record-brief"
    >
      <h3 className="flex items-center gap-2 type-small font-semibold">
        <AiMark size={16} />
        {t("console.record.brief.title")}
      </h3>
      <ul className="mt-2 space-y-1.5">
        {brief.lines.map((l) => {
          const look = TONE[l.tone];
          const I = look.icon;
          return (
            <li key={l.id} className="flex items-start gap-2 type-small">
              <I aria-hidden className={clsx("mt-0.5 size-4 shrink-0", look.className)} />
              <span>{t(l.key, { ...l.params })}</span>
            </li>
          );
        })}
      </ul>
      {assistant && brief.suggestions.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {blocked ? (
            <AiNotForRole />
          ) : (
            brief.suggestions.map((s) => (
              <AiAction
                key={s.id}
                action={t(s.labelKey, { ...s.params })}
                data-testid={s.id === "summarise" ? "summarise-chip" : `record-brief-${s.id}`}
                onPress={() =>
                  assistant.open({
                    prompt: t(s.promptKey, { ...s.params }),
                    send: true,
                  })
                }
              />
            ))
          )}
        </div>
      ) : null}
    </section>
  );
}
