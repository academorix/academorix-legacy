import type { StepView } from "@academorix/api";
import { Accordion, Spinner } from "heroui-native";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { formatNumber } from "@/src/functions/format.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";

import { toolKey } from "./blocks-model";

/*
 * How the agent worked (apps/academorix/docs/src/internal/standards/ui.md "Assistant answers"), on heroui-native Accordion:
 * "Working…" with a spinner while the turn runs — the final text still waits for the output
 * checks — then "Worked for Ns". Opened, one row per model step with the tools it used, by
 * localised name; the server never sends a tool's arguments or results.
 */
export function StepProgress({
  steps,
  running,
  startedAt,
  workedMs,
}: {
  steps: readonly StepView[];
  running: boolean;
  startedAt: number | null;
  workedMs: number | null;
}) {
  const { t } = useI18n();
  const tn = useTn();
  const elapsed = useElapsed(running ? startedAt : null);
  if (!steps.length) return null;
  const ms = running ? elapsed : workedMs;
  const seconds = Math.max(1, Math.round((ms ?? 0) / 1000));
  const label = running
    ? t("mobile.ai.steps.working")
    : ms !== null
      ? t("mobile.ai.steps.worked", { seconds })
      : t("mobile.ai.steps.label");
  return (
    <Accordion selectionMode="single" isCollapsible hideSeparator>
      <Accordion.Item value="steps">
        <Accordion.Trigger
          accessibilityLabel={`${t("mobile.ai.steps.label")}: ${label}`}
          className="min-h-11 flex-row items-center gap-2 py-1"
        >
          {running ? <Spinner size="sm" /> : null}
          <Text accessibilityLiveRegion="polite" className="flex-1 font-body text-sm text-muted">
            {running || ms !== null ? label : tn("mobile.ai.steps.label")}
          </Text>
          <Accordion.Indicator />
        </Accordion.Trigger>
        <Accordion.Content>
          <View className="gap-1.5 pb-1">
            {steps.map((s) => (
              <View key={s.step} className="flex-row gap-2">
                <Text className="font-body-semibold text-xs text-muted">
                  {t("mobile.ai.steps.step", { n: formatNumber(s.step) })}
                </Text>
                <Text className="flex-1 font-body text-xs text-muted">
                  {s.tools.length
                    ? [...new Set(s.tools)].map((name) => t(toolKey(name))).join(" · ")
                    : s.running
                      ? t("mobile.ai.steps.working")
                      : t("mobile.ai.steps.thinking")}
                </Text>
              </View>
            ))}
          </View>
        </Accordion.Content>
      </Accordion.Item>
    </Accordion>
  );
}

/** Milliseconds since `from`, ticking every second while set. */
export function useElapsed(from: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (from === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [from]);
  return from === null ? null : Math.max(0, now - from);
}
