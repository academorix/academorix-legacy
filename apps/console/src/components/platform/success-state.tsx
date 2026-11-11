import { CircleCheckFill, CircleExclamationFill, TriangleExclamationFill } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { KpiStrip } from "@/components/dashboard/analytics/kpi-strip";
import { MetricKpi } from "@/components/dashboard/analytics/metric-kpi";
import { useT } from "@/lib/i18n";

import { autoCloseSeconds, usePreferences } from "./preferences";
import {
  autoDismisses,
  resolveAutoDismissSeconds,
  shownCounts,
  successOutcome,
  tick,
  type SuccessCounts,
} from "./success-state-model";

/*
 * SuccessState (T14, docs/standards/ui.md "The last step: one success state"): the completion
 * step of a drawer or wizard. Icon + what was done, the counts, what happens next, links to the
 * new records, the step's own follow-ups, and — when nothing failed — a countdown that closes the
 * step through `onFinish`. Its length is the person's "Close finished steps" preference (Off, 5,
 * 10 or 20 s; Off means the step never closes itself). The countdown is text (no motion), announced once politely, paused
 * while the tab is hidden, and stopped for good by "Keep open" or any press or key in the step.
 */

export type { SuccessCounts } from "./success-state-model";

export interface SuccessStateProps {
  /** What was done, as a sentence: "12 athletes imported". */
  title: ReactNode;
  counts?: SuccessCounts;
  /** Overrides for the count labels ("Invited" instead of "Created"). */
  countLabels?: Partial<Record<keyof SuccessCounts, string>>;
  /** What happens next, one or two plain sentences. */
  next?: ReactNode;
  /** Links to the new records (keep it to a handful). */
  links?: readonly { label: string; to: string }[];
  /** Follow-ups and details (failed rows, "Send invites now"). */
  children?: ReactNode;
  /** Closes the step (the drawer's Finish). Without it there is no countdown. */
  onFinish?: () => void;
  /**
   * 0 keeps this step open (no countdown). Any other value is ignored: the person's "Close
   * finished steps" preference sets how long the countdown runs.
   */
  autoDismissSeconds?: number;
  className?: string;
}

const ICON = {
  done: { Icon: CircleCheckFill, className: "text-success" },
  partial: { Icon: TriangleExclamationFill, className: "text-warning-text" },
  failed: { Icon: CircleExclamationFill, className: "text-danger" },
} as const;

export function SuccessState({
  title,
  counts,
  countLabels,
  next,
  links,
  children,
  onFinish,
  autoDismissSeconds: requestedSeconds,
  className,
}: SuccessStateProps) {
  const t = useT();
  const { prefs } = usePreferences();
  const autoDismissSeconds = resolveAutoDismissSeconds(
    autoCloseSeconds(prefs.autoClose),
    requestedSeconds,
  );
  const outcome = successOutcome(counts);
  const { Icon, className: iconClass } = ICON[outcome];
  const counting = Boolean(onFinish) && autoDismisses(counts, autoDismissSeconds);
  const [remaining, setRemaining] = useState(autoDismissSeconds);
  // The preference changed while the step is showing: restart from the new length (never from
  // a stale 0, which would close the step at once).
  const [startedWith, setStartedWith] = useState(autoDismissSeconds);
  if (startedWith !== autoDismissSeconds) {
    setStartedWith(autoDismissSeconds);
    setRemaining(autoDismissSeconds);
  }
  const [stopped, setStopped] = useState(false);
  const finish = useRef(onFinish);
  useEffect(() => {
    finish.current = onFinish;
  }, [onFinish]);
  const running = counting && !stopped;
  const nextId = useId();

  // A live region announces a change, not its first content: fill it a moment after mount.
  const [announce, setAnnounce] = useState("");
  useEffect(() => {
    if (!running) return;
    const id = setTimeout(
      () => setAnnounce(t("console.success.closingAnnounce", { seconds: autoDismissSeconds })),
      400,
    );
    return () => clearTimeout(id);
  }, [running, t, autoDismissSeconds]);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(
      () => setRemaining((r) => tick(r, document.visibilityState === "visible")),
      1000,
    );
    return () => clearInterval(id);
  }, [running]);
  useEffect(() => {
    if (running && remaining === 0) finish.current?.();
  }, [running, remaining]);

  const keys = shownCounts(counts);
  return (
    // Any press or key inside the step means the person is reading or acting: stop the countdown.
    <div
      className={clsx("space-y-4", className)}
      onKeyDownCapture={() => setStopped(true)}
      onPointerDownCapture={() => setStopped(true)}
    >
      <div className="flex items-start gap-3" role="status">
        <Icon aria-hidden className={clsx("mt-0.5 size-6 shrink-0", iconClass)} />
        <h3 className="type-h3">{title}</h3>
      </div>
      {keys.length ? (
        <KpiStrip label={t("console.success.countsLabel")}>
          {keys.map((k) => (
            <MetricKpi
              key={k}
              label={countLabels?.[k] ?? t(`console.success.count.${k}`)}
              tone={k === "failed" ? "danger" : undefined}
              value={counts?.[k] ?? 0}
            />
          ))}
        </KpiStrip>
      ) : null}
      {next ? (
        <section aria-labelledby={nextId} className="space-y-1">
          <h4 className="type-label text-muted" id={nextId}>
            {t("console.success.next")}
          </h4>
          <div className="type-body">{next}</div>
        </section>
      ) : null}
      {links?.length ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {links.map((l) => (
            <li key={l.to}>
              <Link className="type-small text-link underline-offset-2 hover:underline" to={l.to}>
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {children}
      {running ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-separator pt-3">
          <p aria-hidden className="type-small text-muted">
            {t("console.success.closingIn", { seconds: remaining })}
          </p>
          <Button size="sm" variant="ghost" onPress={() => setStopped(true)}>
            {t("console.success.keepOpen")}
          </Button>
        </div>
      ) : null}
      {/* Said once when the countdown starts; never every second. */}
      <p aria-live="polite" className="sr-only">
        {running ? announce : ""}
      </p>
    </div>
  );
}
