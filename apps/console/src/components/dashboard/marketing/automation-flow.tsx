import { cn } from "@heroui/react";
import type { ReactNode } from "react";

import { useT } from "@/components/i18n/i18n";

import { AUTOMATION_FLOW_STEPS, moveStep, type AutomationFlowStep } from "./automation-flow-model";

export interface AutomationFlowNode {
  step: AutomationFlowStep;
  title: string;
  summary: string;
  valid: boolean;
}

/*
 * The automation as a vertical flow (trigger, wait, message) with the selected step's fields in a side
 * panel (below the flow on a phone). Steps are a single-choice list: arrow keys move, Enter / Space select.
 * The server holds one of each step, so nothing here adds, moves or removes one.
 */
export function AutomationFlow({
  nodes,
  selected,
  onSelect,
  panel,
}: {
  nodes: readonly AutomationFlowNode[];
  selected: AutomationFlowStep;
  onSelect: (step: AutomationFlowStep) => void;
  panel: ReactNode;
}) {
  const t = useT();
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
      <div
        aria-label={t("console.marketing.automation.flow.label")}
        className="flex flex-col"
        role="radiogroup"
      >
        {nodes.map((n, i) => {
          const on = n.step === selected;
          return (
            <div className="flex flex-col items-stretch" key={n.step}>
              <button
                aria-checked={on}
                aria-label={`${n.title}. ${n.summary}${n.valid ? "" : `. ${t("console.marketing.automation.flow.needsAttention")}`}`}
                className={cn(
                  "group flex min-h-11 w-full flex-col gap-0.5 rounded-control border px-3 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-focus sm:min-h-8",
                  on
                    ? "border-(--lit-edge) bg-accent-soft"
                    : "border-border bg-surface hover:bg-surface-row-hover",
                )}
                role="radio"
                tabIndex={on ? 0 : -1}
                type="button"
                onClick={() => onSelect(n.step)}
                onKeyDown={(e) => {
                  const dir =
                    e.key === "ArrowDown" || e.key === "ArrowRight"
                      ? 1
                      : e.key === "ArrowUp" || e.key === "ArrowLeft"
                        ? -1
                        : 0;
                  if (!dir) return;
                  e.preventDefault();
                  const next = moveStep(n.step, dir);
                  onSelect(next);
                  const radios =
                    e.currentTarget.parentElement?.parentElement?.querySelectorAll<HTMLElement>(
                      "[role=radio]",
                    );
                  radios?.[AUTOMATION_FLOW_STEPS.indexOf(next)]?.focus();
                }}
              >
                <span className="type-small flex items-center gap-2 font-medium! text-foreground group-aria-checked:font-semibold!">
                  <span aria-hidden className="text-muted">
                    {i + 1}
                  </span>
                  {n.title}
                  {n.valid ? null : (
                    <span className="type-caption rounded-full bg-warning/15 px-2 text-warning">
                      {t("console.marketing.automation.flow.needsAttention")}
                    </span>
                  )}
                </span>
                <span className="type-caption truncate text-muted">{n.summary}</span>
              </button>
              {i < nodes.length - 1 ? (
                <span aria-hidden className="mx-auto h-4 w-px bg-border" />
              ) : null}
            </div>
          );
        })}
        <p className="type-caption mt-3 text-muted">
          {t("console.marketing.automation.flow.fixed")}
        </p>
      </div>
      <div
        aria-label={t("console.marketing.automation.flow.panel")}
        className="min-w-0 space-y-4 rounded-surface border border-border bg-surface p-4"
        role="region"
      >
        {panel}
      </div>
    </div>
  );
}
