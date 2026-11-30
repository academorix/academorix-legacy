import { useTrack } from "@academorix/analytics/native";
import { useAiHintPress, useAiHints, useAssistantAvailability } from "@academorix/api/react";
import { pickScreenHint, type AiHint as AiHintValue } from "@academorix/domain";
import { Button } from "heroui-native";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";

import { useAssistant } from "@/src/components/ai/assistant";
import { AiAction } from "@/src/components/ui/ai-action";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * "Let AI draft this" on mobile (plan ai-full-scope §5, Parent artboard): a small AI-edge action
 * on an inbox or to-do row, with "Don't suggest this". It opens the Sidekick on the hint's
 * capability; the result is a draft (or, from the agent, an approval card), never an automatic
 * action. The row carries `ai` only when the server allowed it for this person; `…/shown` answers
 * whether it may show at all (3 unused showings, 3 a day, stopped after "Don't suggest this" or 2
 * uses), and `useScreenHint` keeps it to one per screen. Nothing renders while `ai.hints` is off.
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

export function AiHint({ hint, place }: { hint: AiHintValue; place: AiHintPlace }) {
  const { t } = useI18n();
  const track = useTrack();
  const assistant = useAssistant();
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
          track("ai_hint_shown", { hint_kind: hint.kind, surface: "mobile", place });
        },
      },
    );
    // Once per mount: the server counts each showing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!show || !assistant.available) return null;

  return (
    <View className="flex-row flex-wrap items-center gap-2" testID="ai-hint">
      <AiAction
        action={t("mobile.ai.hint.draft")}
        onPress={() => {
          press.mutate({ press: "used", kind: hint.kind });
          track("ai_hint_used", { hint_kind: hint.kind, surface: "mobile", place });
          assistant.open({ topic: hint.capability });
        }}
      />
      <Button
        size="sm"
        variant="ghost"
        className="min-h-11"
        accessibilityLabel={t("mobile.ai.hint.dismissA11y")}
        onPress={() => {
          void Haptics.selectionAsync();
          setShow(false);
          press.mutate({ press: "dismissed", kind: hint.kind });
          track("ai_hint_dismissed", { hint_kind: hint.kind, surface: "mobile", place });
        }}
      >
        <Button.Label className="font-body-medium">{t("mobile.ai.hint.dismiss")}</Button.Label>
      </Button>
    </View>
  );
}
