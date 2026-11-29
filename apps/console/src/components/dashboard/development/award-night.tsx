import { useAwards } from "@academorix/api/react";
import { ChevronLeft, ChevronRight, Play, Xmark } from "@gravity-ui/icons";
import { Sheet } from "@heroui-pro/react/sheet";
import { Button, Card, Chip, Kbd } from "@heroui/react";
import { useMemo, useState } from "react";

import { OverlaySheet } from "@/components/dashboard/drawer";
import { FitSegment } from "@/components/dashboard/layout/fit-segment";
import { ShortcutKbd } from "@/components/platform";
import { EmptyState } from "@/components/platform/empty-state";
import { PageState } from "@/components/platform/page-states";
import { useT } from "@/components/i18n/i18n";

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
              <FitSegment
                ariaLabel={t("console.development.awards.night.period")}
                options={periods.map((p) => ({ id: p, label: periodLabel(p) }))}
                value={period}
                onChange={setPicked}
              />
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
  const step = steps[index]!;
  // Next / Previous stay enabled and clamp at the ends, so focus never drops out of the dialog.
  const move = (d: number) => onChange(clampStep(index + d, steps.length));
  // Arrow keys follow reading direction: in RTL the left arrow is "next".
  const rtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
  return (
    <OverlaySheet
      ariaLabel={t("console.development.awards.night.presenterAria")}
      isOpen
      size="full"
      onOpenChange={(open) => !open && onClose()}
    >
      <div
        className="flex min-h-0 flex-1 flex-col"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") move(rtl ? -1 : 1);
          else if (e.key === "ArrowLeft") move(rtl ? 1 : -1);
        }}
      >
        <Sheet.Header className="flex flex-row items-center justify-between gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-2 md:px-8">
          <p aria-live="polite" className="type-small text-muted tabular-nums">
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
        </Sheet.Header>
        <Sheet.Body className="flex min-h-0 flex-1 items-center justify-center overflow-auto px-4 py-4 md:px-8">
          <CertificateSheet c={step.award.certificate} />
        </Sheet.Body>
        <div className="flex items-center justify-center gap-3 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Button variant="secondary" onPress={() => move(-1)}>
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
            <ShortcutKbd always shortcut={{ key: "Escape" }} />
          </span>
          <Button onPress={() => move(1)}>
            {t("console.development.awards.night.next")}
            <ChevronRight aria-hidden className="size-4 rtl:rotate-180" />
          </Button>
        </div>
      </div>
    </OverlaySheet>
  );
}
