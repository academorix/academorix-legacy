import { Button } from "@heroui/react";
import { useEffect, useId, useState } from "react";

import { AiMark } from "@/components/platform/ai-mark";
import { AiStatus } from "@/components/platform/ai-status";
import { useT } from "@/components/i18n/i18n";

import { handoffCanStop, type HandoffPhase } from "./handoff-model";

const PHASE_KEY = {
  waiting: "console.assistant.handoff.waiting",
  working: "console.assistant.handoff.keepWorking",
  needsAnswer: "console.assistant.handoff.needsAnswer",
  needsApproval: "console.assistant.handoff.needsApproval",
  ready: "console.assistant.handoff.ready",
  stopped: "console.assistant.handoff.stopped",
} as const satisfies Record<HandoffPhase, string>;

/*
 * The panel takes it (R1-29, board `AiHandoff`): "Working on: <what the page handed over>" above
 * the conversation, the AI mark streaking while it runs, its state in words (`AiStatus`: working
 * with the seconds, needs your approval, done) and one sentence on what happens next. While it
 * runs the person may Stop it; once it is ready or stopped they may clear the strip. A plain
 * surface with one fine edge: the AI edge belongs to AI actions only (ui.md, point 3), and there
 * is no glow, wash or sparkle. The sentence is a polite live region, so a screen reader hears each
 * change once.
 */
export function HandoffStrip({
  label,
  phase,
  startedAt,
  onStop,
  onDismiss,
}: {
  label: string;
  phase: HandoffPhase;
  /** When the handed-over turn started (the "Working · 6s" count). */
  startedAt?: number | null;
  onStop: () => void;
  onDismiss: () => void;
}) {
  const t = useT();
  const id = useId();
  const working = phase === "working";
  const elapsed = useElapsedSeconds(working ? (startedAt ?? null) : null);
  const status =
    phase === "working"
      ? "working"
      : phase === "needsApproval"
        ? "needsApproval"
        : phase === "ready"
          ? "done"
          : null;
  return (
    <section
      aria-busy={working || undefined}
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-2 rounded-surface border border-separator bg-surface p-3"
      data-phase={phase}
      data-testid="assistant-handoff"
    >
      <div className="flex items-start gap-2">
        <AiMark className="mt-0.5 shrink-0" size={16} working={working} />
        <h3 className="type-body m-0 min-w-0 flex-1 font-semibold" id={`${id}-title`}>
          {t("console.assistant.handoff.workingOn", { label })}
        </h3>
        {status ? <AiStatus seconds={elapsed} state={status} /> : null}
      </div>
      <p aria-live="polite" className="type-small m-0 text-muted" role="status">
        {t(PHASE_KEY[phase])}
      </p>
      {handoffCanStop(phase) || phase === "ready" || phase === "stopped" ? (
        <div className="flex flex-wrap gap-2">
          {handoffCanStop(phase) ? (
            <Button
              aria-label={t("console.assistant.handoff.stopLabel", { label })}
              className="min-h-11 sm:min-h-8"
              data-testid="assistant-handoff-stop"
              size="sm"
              variant="secondary"
              onPress={onStop}
            >
              {t("console.assistant.handoff.stop")}
            </Button>
          ) : phase === "ready" || phase === "stopped" ? (
            <Button
              aria-label={t("console.assistant.handoff.dismissLabel", { label })}
              className="min-h-11 sm:min-h-8"
              data-testid="assistant-handoff-dismiss"
              size="sm"
              variant="tertiary"
              onPress={onDismiss}
            >
              {t("console.assistant.handoff.dismiss")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** Whole seconds since `from`, ticking every second while set (`AiStatus` "Working · 6s"). */
function useElapsedSeconds(from: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (from === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [from]);
  return from === null ? 0 : Math.max(0, Math.floor((now - from) / 1000));
}
