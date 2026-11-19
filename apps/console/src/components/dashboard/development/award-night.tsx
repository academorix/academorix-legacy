import { useAwards } from "@academorix/api/react";
import { ChevronLeft, ChevronRight, Play, Xmark } from "@gravity-ui/icons";
import { Button, Card, Chip, Kbd } from "@heroui/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { EmptyState } from "@/components/platform/empty-state";
import { PageState } from "@/components/platform/page-states";
import { useT } from "@/lib/i18n";

import { clampStep, flatSteps, nightPeriods, runningOrder } from "./award-night-model";
import { CertificateSheet } from "./certificate-sheet";

/**
 * Awards night: the live awards of one period as a running order (grouped, headline award last)
 * and a presenter mode that steps through them full screen with the certificate. Arrow keys and
 * the buttons move; Escape leaves. Read-only: nothing is written.
 */
export function AwardsNightPanel() {
  const t = useT();
  const awards = useAwards();
  const periods = useMemo(() => nightPeriods(awards.data ?? []), [awards.data]);
  const [picked, setPicked] = useState<string | null>(null);
  const period = picked !== null && periods.includes(picked) ? picked : (periods[0] ?? "");
  const groups = useMemo(() => runningOrder(awards.data ?? [], period), [awards.data, period]);
  const steps = useMemo(() => flatSteps(groups), [groups]);
  const [presenting, setPresenting] = useState<number | null>(null);
  const periodLabel = (p: string) => p || t("console.development.awards.night.noPeriod");

  return (
    <div className="space-y-4">
      <PageState
        error={awards.error}
        isPending={awards.isPending}
        label={t("console.development.awards.loadingAwards")}
        onRetry={() => void awards.refetch()}
        rows={4}
      >
        {periods.length === 0 ? (
          <Card>
            <EmptyState
              title={t("console.development.awards.night.empty")}
              why={t("console.development.awards.night.emptyWhy")}
            />
          </Card>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                aria-label={t("console.development.awards.night.period")}
                className="flex flex-wrap gap-2"
                role="group"
              >
                {periods.map((p) => (
                  <Button
                    key={p || "none"}
                    aria-pressed={p === period}
                    size="sm"
                    variant={p === period ? "primary" : "secondary"}
                    onPress={() => setPicked(p)}
                  >
                    {periodLabel(p)}
                  </Button>
                ))}
              </div>
              <Button isDisabled={steps.length === 0} onPress={() => setPresenting(0)}>
                <Play aria-hidden className="size-4" />
                {t("console.development.awards.night.present")}
              </Button>
            </div>
            <ol className="space-y-4">
              {groups.map((g) => (
                <li key={g.key}>
                  <Card className="space-y-2 p-4">
                    <p className="font-semibold">
                      {g.templateName}{" "}
                      <span className="type-small font-normal text-muted tabular-nums">
                        {t("console.development.awards.night.groupCount", {
                          count: g.steps.length,
                        })}
                      </span>
                    </p>
                    <ol className="space-y-1">
                      {g.steps.map((s) => (
                        <li key={s.award.id}>
                          <Button
                            className="h-auto w-full justify-start gap-3 py-1.5 text-start"
                            variant="ghost"
                            onPress={() => setPresenting(s.position - 1)}
                          >
                            <Chip size="sm" variant="soft">
                              <Chip.Label className="tabular-nums">{s.position}</Chip.Label>
                            </Chip>
                            <span className="min-w-0 flex-1 truncate type-small">
                              {s.award.athleteName}
                              {s.award.level ? ` · ${s.award.level}` : ""}
                            </span>
                          </Button>
                        </li>
                      ))}
                    </ol>
                  </Card>
                </li>
              ))}
            </ol>
          </>
        )}
      </PageState>
      {presenting !== null && steps.length > 0 ? (
        <PresenterMode
          index={clampStep(presenting, steps.length)}
          steps={steps}
          onChange={setPresenting}
          onClose={() => setPresenting(null)}
        />
      ) : null}
    </div>
  );
}

function PresenterMode({
  steps,
  index,
  onChange,
  onClose,
}: {
  steps: ReturnType<typeof flatSteps>;
  index: number;
  onChange: (i: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const step = steps[index]!;
  useEffect(() => {
    ref.current?.focus();
  }, []);
  // Arrow keys follow reading direction: in RTL the left arrow is "next".
  const move = (d: number) => onChange(clampStep(index + d, steps.length));
  const rtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
  return (
    <div
      ref={ref}
      aria-label={t("console.development.awards.night.presenterAria")}
      aria-modal="true"
      className="fixed inset-0 z-50 flex flex-col bg-background p-4 outline-none md:p-8"
      role="dialog"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        else if (e.key === "ArrowRight") move(rtl ? -1 : 1);
        else if (e.key === "ArrowLeft") move(rtl ? 1 : -1);
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="type-small text-muted tabular-nums" aria-live="polite">
          {t("console.development.awards.night.progress", {
            current: index + 1,
            total: steps.length,
          })}
        </p>
        <Button
          isIconOnly
          aria-label={t("console.development.awards.night.exit")}
          variant="ghost"
          onPress={onClose}
        >
          <Xmark aria-hidden className="size-5" />
        </Button>
      </div>
      <div className="flex flex-1 items-center justify-center overflow-auto py-4">
        <CertificateSheet c={step.award.certificate} />
      </div>
      <div className="flex items-center justify-center gap-3">
        <Button isDisabled={index === 0} variant="secondary" onPress={() => move(-1)}>
          <ChevronLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t("console.development.awards.night.previous")}
        </Button>
        <span className="hidden items-center gap-1 type-small text-muted md:flex">
          <Kbd>
            <Kbd.Content>←</Kbd.Content>
          </Kbd>
          <Kbd>
            <Kbd.Content>→</Kbd.Content>
          </Kbd>
          <Kbd>
            <Kbd.Content>Esc</Kbd.Content>
          </Kbd>
        </span>
        <Button isDisabled={index === steps.length - 1} onPress={() => move(1)}>
          {t("console.development.awards.night.next")}
          <ChevronRight aria-hidden className="size-4 rtl:rotate-180" />
        </Button>
      </div>
    </div>
  );
}
