import { ArrowRight } from "@gravity-ui/icons";
import { ProgressBar } from "@heroui/react";
import { clsx } from "clsx";
import { Link } from "react-router";

import { StripWords } from "@/components/platform/shell/strip-pending";
import { useT } from "@/components/i18n/i18n";

import { StepIcon } from "./go-live-page";
import type { SetupProgress } from "./setup-model";
import { useStepCopy } from "./step-copy";
import type { ReadinessStep } from "@academorix/api";

/*
 * The checklist as the guide and Home draw it: progress, then each step (title, state) linking to
 * where it is finished. The steps and their states are the server's (`GET /tenancy/readiness`).
 */
/** `pending`: readiness is out; the label's line is held under a skeleton. */
export function SetupProgressBar({
  progress,
  pending = false,
}: {
  progress: SetupProgress;
  pending?: boolean;
}) {
  const t = useT();
  const label = t("console.setup.guide.progress", { done: progress.done, total: progress.total });
  return (
    <ProgressBar
      aria-label={t("console.setup.guide.progress", {
        done: progress.done,
        total: progress.total,
      })}
      maxValue={Math.max(progress.total, 1)}
      minValue={0}
      size="sm"
      value={progress.done}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="type-small text-muted">
          {pending ? <StripWords>{label}</StripWords> : label}
        </span>
      </div>
      <ProgressBar.Track>
        <ProgressBar.Fill />
      </ProgressBar.Track>
    </ProgressBar>
  );
}

export function SetupStepList({
  steps,
  onNavigate,
}: {
  steps: readonly ReadinessStep[];
  onNavigate?: () => void;
}) {
  const copy = useStepCopy();
  return (
    <ul className="divide-y divide-separator">
      {steps.map((s) => {
        const c = copy(s);
        return (
          <li key={s.id}>
            <Link
              className="flex items-center gap-3 px-1 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-focus"
              to={s.link}
              onClick={onNavigate}
            >
              <StepIcon step={s} />
              <span className="min-w-0 flex-1">
                <span
                  className={clsx(
                    "block truncate type-small font-semibold",
                    s.state === "done" && "text-muted",
                  )}
                >
                  {c.title}
                </span>
                <span className="block truncate type-caption text-muted">{c.state}</span>
              </span>
              <ArrowRight aria-hidden className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
