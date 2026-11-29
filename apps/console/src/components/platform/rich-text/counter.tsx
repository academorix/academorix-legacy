import { CircleExclamation } from "@gravity-ui/icons";
import { clsx } from "clsx";

import { useT } from "@/components/i18n/i18n";

import type { CounterState } from "./model";

/**
 * The editor's counter: characters, or SMS messages (Arabic and Russian text fits fewer
 * characters in one message). Over the limit it turns danger with an icon and words, never colour
 * alone, and a separate polite status announces only the move across the limit.
 */
export function RichTextCounter({ state, id }: { state: CounterState | null; id?: string }) {
  const t = useT();
  if (!state) return null;
  const text =
    state.kind === "sms" && state.sms
      ? t("console.richText.counter.sms", {
          segments: state.sms.segments,
          max: state.max,
          count: state.count,
        })
      : t("console.richText.counter.characters", { count: state.count, max: state.max });
  return (
    <div className="flex flex-col items-end gap-0.5">
      <span
        className={clsx(
          "inline-flex items-center gap-1 type-caption tabular-nums",
          state.over ? "text-danger" : "text-muted",
        )}
        id={id}
      >
        {state.over ? <CircleExclamation aria-hidden className="size-3.5" /> : null}
        {text}
      </span>
      {state.sms?.encoding === "ucs2" ? (
        <span className="type-caption text-muted">
          {t("console.richText.counter.smsUnicode", { size: state.sms.perSegment })}
        </span>
      ) : null}
      <span className="sr-only" role="status">
        {state.over ? t("console.richText.counter.over") : ""}
      </span>
    </div>
  );
}
