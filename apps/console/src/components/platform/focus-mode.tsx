import { ArrowsExpand, Xmark } from "@gravity-ui/icons";
import { Sheet } from "@heroui-pro/react/sheet";
import { Button, Label, ProgressBar } from "@heroui/react";
import type { ReactNode } from "react";

import { formatTime } from "@/components/dashboard/datetime";
import { OverlaySheet } from "@/components/dashboard/drawer";
import { useT } from "@/components/i18n/i18n";

import { percent, type FocusProgress } from "./focus-mode-model";

export {
  fixtureDayFocus,
  registerFocus,
  rosterFocus,
  type FocusProgress,
} from "./focus-mode-model";

/*
 * Focus Mode (spec 056 §17) — a wall-screen view of one page: the shell's sidebar and header
 * are covered by a full-screen sheet, the page's KPIs are large (`MetricKpi size="lg"`) and
 * each session / team / fixture gets a progress bar. Esc or "Exit focus" closes it and focus
 * returns to the button that opened it.
 *
 * Live: the figures come from the page's own query hooks, which the app-wide record-changed
 * subscriber (`useLiveInvalidation`, mounted in the root) refetches on every change — so
 * check-ins move the counts without a reload. Used by Teams → rosters, Attendance → registers
 * and Competition → fixtures (today); nothing else.
 */

/** The page action that opens Focus Mode. */
export function FocusModeButton({ onPress }: { onPress: () => void }) {
  const t = useT();
  return (
    <Button variant="secondary" onPress={onPress}>
      <ArrowsExpand aria-hidden className="size-4" />
      {t("console.layout.focus")}
    </Button>
  );
}

export function FocusModeShell({
  isOpen,
  onClose,
  title,
  subtitle,
  kpis,
  progress = [],
  progressLabel,
  updatedAt,
  empty,
  children,
  guardExit,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: ReactNode;
  /** A `KpiStrip` of `MetricKpi size="lg"`. */
  kpis?: ReactNode;
  progress?: readonly FocusProgress[];
  /** The bars' group name ("Sessions today"). Required when there are bars. */
  progressLabel?: string;
  /** react-query `dataUpdatedAt` (ms) — shown as "updated 16:42". */
  updatedAt?: number;
  /** Shown instead of the bars when there are none. */
  empty?: ReactNode;
  /** Body for a screen that is neither KPIs nor bars (a dashboard's widgets, in kiosk mode). */
  children?: ReactNode;
  /**
   * Kiosk: leaving asks first. Esc, the sheet's dismiss and "Exit focus" all call this with the
   * real `onClose`, which the guard runs only once the PIN was accepted. Without it, leaving is free.
   */
  guardExit?: (leave: () => void) => void;
}) {
  const t = useT();
  const requestClose = () => (guardExit ? guardExit(onClose) : onClose());
  return (
    <OverlaySheet
      ariaLabel={title}
      isOpen={isOpen}
      size="full"
      onOpenChange={(open) => !open && requestClose()}
    >
      <Sheet.Header className="flex flex-row flex-wrap items-start gap-4 border-b border-separator px-6 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4 lg:px-10">
        <div className="min-w-0 flex-1">
          <Sheet.Heading className="type-display truncate">{title}</Sheet.Heading>
          {subtitle ? <div className="type-small mt-1 text-muted">{subtitle}</div> : null}
          {updatedAt ? (
            <p aria-live="polite" className="type-caption mt-1 text-muted">
              {t("console.focus.updated", { time: formatTime(new Date(updatedAt).toISOString()) })}
            </p>
          ) : null}
        </div>
        {guardExit ? null : (
          <span className="type-caption hidden self-center text-muted md:inline">
            {t("console.focus.escHint")}
          </span>
        )}
        <Button variant="secondary" onPress={requestClose}>
          <Xmark aria-hidden className="size-4" />
          {t("console.layout.exitFocus")}
        </Button>
      </Sheet.Header>
      <Sheet.Body className="min-h-0 flex-1 space-y-8 overflow-y-auto px-6 py-6 lg:px-10">
        {kpis}
        {children}
        {progressLabel ? (
          <section aria-label={progressLabel} className="space-y-4">
            <h3 className="type-title text-muted">{progressLabel}</h3>
            {progress.length === 0 ? (
              (empty ?? null)
            ) : (
              <ul className="grid gap-x-10 gap-y-5 xl:grid-cols-2">
                {progress.map((p) => (
                  <li key={p.id}>
                    <ProgressBar
                      aria-label={p.label}
                      maxValue={100}
                      minValue={0}
                      value={percent(p)}
                    >
                      <div className="flex items-baseline justify-between gap-4">
                        <Label className="truncate type-body-lg font-semibold">{p.label}</Label>
                        <span className="type-data type-body-lg tabular-nums">
                          {p.value}/{p.max}
                        </span>
                      </div>
                      <ProgressBar.Track>
                        <ProgressBar.Fill />
                      </ProgressBar.Track>
                    </ProgressBar>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
      </Sheet.Body>
    </OverlaySheet>
  );
}
