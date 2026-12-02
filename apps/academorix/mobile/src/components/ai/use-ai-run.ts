import {
  aiFailureOf,
  assistantLocale,
  type AssistantRunInput,
  type AssistantRunResult,
} from "@academorix/api";
import { useAssistantRun } from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { useCallback, useRef, useState } from "react";

import { useI18n } from "@/src/components/i18n/i18n";

import type { AiRunState } from "./ai-result";

type RunInput = Omit<AssistantRunInput, "idempotencyKey" | "locale">;

/**
 * Run one Academorix AI capability in the app's language and keep its state for `AiResult`.
 * `retry` repeats the last request; `onResult` gets the full result (assessment suggestions).
 */
export function useAiRun(onResult?: (r: AssistantRunResult) => void) {
  const { locale } = useI18n();
  const run = useAssistantRun();
  const [state, setState] = useState<AiRunState>({ status: "idle" });
  const last = useRef<RunInput | null>(null);

  const start = useCallback(
    (input: RunInput) => {
      last.current = input;
      setState({ status: "running" });
      run.mutate(
        { ...input, locale: assistantLocale(locale) },
        {
          onSuccess: (r) => {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            // The server's metered credits (token pricing on); absent while it is off.
            setState({
              status: "done",
              text: r.text,
              ...(typeof r.credits === "number" ? { credits: r.credits } : {}),
            });
            onResult?.(r);
          },
          onError: (e) => {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            setState({ status: "failed", failure: aiFailureOf(e) });
          },
        },
      );
    },
    [run, locale, onResult],
  );

  const retry = useCallback(() => {
    if (last.current) start(last.current);
  }, [start]);

  const reset = useCallback(() => setState({ status: "idle" }), []);

  return { state, start, retry, reset };
}
