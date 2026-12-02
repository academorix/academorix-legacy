import type { StepView } from "@academorix/api";
import { ChainOfThought } from "@heroui-pro/react/chain-of-thought";
import { useEffect, useState } from "react";

import { useI18n, useT } from "@/components/i18n/i18n";

import { toolKey } from "./tool-names";

/*
 * How the agent worked (apps/academorix/docs/src/internal/standards/ui.md "Assistant answers"): HeroUI Pro ChainOfThought.
 * "Working…" with a shimmer while the turn runs — the final text still waits for the output
 * checks — then "Worked for Ns". One row per model step with the tools it used, by localised
 * name; the server never sends a tool's arguments or results.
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
  const t = useT();
  const { format } = useI18n();
  const elapsed = useElapsed(running ? startedAt : null);
  if (!steps.length) return null;
  const ms = running ? elapsed : workedMs;
  const seconds = Math.max(1, Math.round((ms ?? 0) / 1000));
  const label = running
    ? t("console.assistant.steps.working")
    : ms !== null
      ? t("console.assistant.steps.worked", { seconds })
      : t("console.assistant.steps.label");
  return (
    <ChainOfThought aria-label={t("console.assistant.steps.label")} isStreaming={running}>
      <ChainOfThought.Trigger className="type-small min-h-11 text-muted sm:min-h-8">
        {label}
      </ChainOfThought.Trigger>
      <ChainOfThought.Content>
        <ChainOfThought.Steps>
          {steps.map((s) => (
            <ChainOfThought.Step
              key={s.step}
              label={t("console.assistant.steps.step", { n: format.number(s.step) })}
            >
              <span className="type-small text-muted">
                {s.tools.length
                  ? [...new Set(s.tools)].map((name) => t(toolKey(name))).join(" · ")
                  : s.running
                    ? t("console.assistant.steps.working")
                    : t("console.assistant.steps.thinking")}
              </span>
            </ChainOfThought.Step>
          ))}
        </ChainOfThought.Steps>
      </ChainOfThought.Content>
    </ChainOfThought>
  );
}

/** Milliseconds since `from`, ticking every second while set. */
function useElapsed(from: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (from === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [from]);
  return from === null ? null : Math.max(0, now - from);
}
