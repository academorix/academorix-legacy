import { useTrack } from "@academorix/analytics/react";
import { useAiHintPress, useAiHints, useAssistantAvailability } from "@academorix/api/react";
import { pickScreenHint, type AiHint as AiHintValue } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { useOptionalAssistant } from "@/components/dashboard/assistant/assistant-context";
import { useT } from "@/components/i18n/i18n";

import { AiAction } from "./ai-action";

/*
 * "Let AI draft this" (plan ai-full-scope §5, Parent artboard): a small AI-edge action on an inbox
 * or to-do row, with "Don't suggest this". Pressing it opens the Sidekick with the draft request
 * in the composer; the result is a draft or an approval card, never an automatic action.
 *
 * The server decides everything: the row carries `ai` only when the assistant allowed it for this
 * person (flag, academy AI on, their grants, the child's AI consent), and `POST …/shown` answers
 * whether it may show at all (3 unused showings, 3 a day, stopped after "Don't suggest this" or 2
 * uses). At most one hint per screen: `useScreenHint` picks it. Nothing renders while `ai.hints`
 * is off (no `ai` on any row, `features.hints` false).
 */

export type AiHintPlace = "inbox" | "todo" | "home";

/** The one row of a screen that may show its hint (at most 1 per screen), or null. */
export function useScreenHint<T extends { ai?: AiHintValue | null }>(rows: readonly T[]): T | null {
  const availability = useAssistantAvailability();
  const on = availability.data?.features?.hints === true;
  const hints = useAiHints(on && rows.some((r) => !!r.ai));
  if (!on || !hints.data?.suggest) return null;
  const picked = pickScreenHint(
    hints.data.state,
    rows.map((r) => (r.ai ? { kind: r.ai.kind, row: r } : null)),
    hints.data.day,
  );
  return picked?.row ?? null;
}

export function AiHint({
  hint,
  place,
  prompt,
}: {
  hint: AiHintValue;
  place: AiHintPlace;
  /** What goes into the Sidekick's composer ("Draft a reply about the cancelled plan"). */
  prompt: string;
}) {
  const t = useT();
  const track = useTrack();
  const assistant = useOptionalAssistant();
  const press = useAiHintPress();
  const [show, setShow] = useState(false);
  const asked = useRef(false);

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    press.mutate(
      { press: "shown", kind: hint.kind },
      {
        onSuccess: (r) => {
          if (!r.show) return;
          setShow(true);
          track("ai_hint_shown", { hint_kind: hint.kind, surface: "console", place });
        },
      },
    );
    // Once per mount: the server counts each showing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!show || !assistant) return null;

  const use = () => {
    press.mutate({ press: "used", kind: hint.kind });
    track("ai_hint_used", { hint_kind: hint.kind, surface: "console", place });
    assistant.open({ prompt });
  };
  const dismiss = () => {
    setShow(false);
    press.mutate({ press: "dismissed", kind: hint.kind });
    track("ai_hint_dismissed", { hint_kind: hint.kind, surface: "console", place });
  };

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="ai-hint">
      <AiAction action={t("console.assistant.hint.draft")} size="sm" onPress={use} />
      <Button className="min-h-11 sm:min-h-8" size="sm" variant="tertiary" onPress={dismiss}>
        {t("console.assistant.hint.dismiss")}
      </Button>
    </div>
  );
}
